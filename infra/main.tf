terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
  backend "s3" {}
}

provider "aws" { region = "us-east-1" }

variable "dns_role_arn" { type = string }

provider "aws" {
  alias  = "dns"
  region = "us-east-1"
  assume_role { role_arn = var.dns_role_arn }
}

variable "domain" { default = "artemis.spixord.com" }
variable "zone" { default = "spixord.com" }
variable "api_origin" { default = "https://spixord.com" }
variable "github_sub" {
  type    = string
  default = "repo:Spixord/Artemis:environment:production"
}

data "aws_caller_identity" "me" {}
data "aws_route53_zone" "main" {
  provider = aws.dns
  name     = var.zone
}
data "aws_cloudfront_cache_policy" "optimized" { name = "Managed-CachingOptimized" }


locals {
  distribution_id  = "E1J0VAFMIX1PTP" # Spixord's
  distribution_arn = "arn:aws:cloudfront::${data.aws_caller_identity.me.account_id}:distribution/${local.distribution_id}"
}


resource "aws_s3_bucket" "b" {
  for_each = toset(["site", "deps"])
  bucket   = "spixord-prod-artemis-${each.key}-${data.aws_caller_identity.me.account_id}"
}

resource "aws_s3_bucket_public_access_block" "b" {
  for_each                = aws_s3_bucket.b
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "deps" {
  bucket = aws_s3_bucket.b["deps"].id
  versioning_configuration { status = "Enabled" }
}

resource "aws_acm_certificate" "site" {
  domain_name       = var.domain
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "validation" {
  provider = aws.dns
  for_each = { for o in aws_acm_certificate.site.domain_validation_options : o.domain_name => o }
  zone_id  = data.aws_route53_zone.main.zone_id
  name     = each.value.resource_record_name
  type     = each.value.resource_record_type
  records  = [each.value.resource_record_value]
  ttl      = 60
}

resource "aws_acm_certificate_validation" "site" {
  certificate_arn         = aws_acm_certificate.site.arn
  validation_record_fqdns = [for r in aws_route53_record.validation : r.fqdn]
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "artemis-site"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_function" "spa" {
  name    = "artemis-spa"
  runtime = "cloudfront-js-2.0"
  code    = <<-JS
    function handler(event) {
      var r = event.request;
      if (!r.uri.split('/').pop().includes('.')) r.uri = '/index.html';
      return r;
    }
  JS
}

resource "aws_cloudfront_response_headers_policy" "site" {
  name = "artemis-security-policy"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 31536000
      override                   = true
    }
    content_type_options { override = true }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
    content_security_policy {
      override = true
      content_security_policy = join("; ", [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval' blob:",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' data: blob: ${var.api_origin}",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ])
    }
  }

  custom_headers_config {
    items {
      header   = "Cross-Origin-Opener-Policy"
      value    = "same-origin"
      override = true
    }
    items {
      header   = "Cross-Origin-Embedder-Policy"
      value    = "require-corp"
      override = true
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.b["site"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.b["site"].arn}/*"
      Condition = { StringEquals = { "AWS:SourceArn" = local.distribution_arn } }
    }]
  })
}

resource "aws_iam_role" "deploy" {
  name = "artemis-deploy-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = "arn:aws:iam::${data.aws_caller_identity.me.account_id}:oidc-provider/token.actions.githubusercontent.com" }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = { StringEquals = {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        "token.actions.githubusercontent.com:sub" = var.github_sub
      } }
    }]
  })
  permissions_boundary = "arn:aws:iam::${data.aws_caller_identity.me.account_id}:policy/artemis-deploy-boundary-policy"
}

resource "aws_iam_role_policy" "deploy" {
  name = "artemis-deploy-policy"
  role = aws_iam_role.deploy.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.b["site"].arn },
      { Effect = "Allow", Action = ["s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.b["site"].arn}/*" },
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.b["deps"].arn}/materialx/*" },
      { Effect = "Allow", Action = "cloudfront:CreateInvalidation", Resource = local.distribution_arn },
    ]
  })
}

output "role_arn" { value = aws_iam_role.deploy.arn }
output "site_bucket" { value = aws_s3_bucket.b["site"].bucket }
output "deps_bucket" { value = aws_s3_bucket.b["deps"].bucket }
output "distribution_id" { value = local.distribution_id }
