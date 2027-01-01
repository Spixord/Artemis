use anyhow::{Context, Result};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

fn main() -> Result<()> {
    let cmd = env::args().nth(1).unwrap_or_else(|| "help".into());

    match cmd.as_str() {
        "build" => build(),
        "build-wasm" => build_wasm(),
        "check" => check(),
        "dev" => dev(),
        "docs" => docs(),
        "clean" => clean(),
        _ => help(),
    }
}

fn help() -> Result<()> {
    println!(
        r#"
        xtask commands:

        cargo run -p xtask build
        cargo run -p xtask build-wasm
        cargo run -p xtask check
        cargo run -p xtask dev
        cargo run -p xtask -- docs
        cargo run -p xtask clean
        "#
    );

    Ok(())
}

fn build() -> Result<()> {
    build_wasm()?;
    Ok(())
}

fn check() -> Result<()> {
    run(Command::new("cargo").args(["check", "--workspace", "--exclude", "artemis-runtime"]))?;

    Ok(())
}

fn dev() -> Result<()> {
    build()
}

fn docs() -> Result<()> {
    ensure_mdbook()?;

    let repo = repo_root();

    let book_dir = repo.join("docs");

    let target_dir = repo.join("target");
    let site_dir = target_dir.join("docs-site");

    // rustdoc's generated output
    let rustdoc_output = target_dir.join("wasm32-unknown-unknown").join("doc");

    // Final published Rust API reference location
    let rustdoc_site = site_dir.join("reference").join("rust");

    if !book_dir.join("book.toml").is_file() {
        anyhow::bail!("Documentation book.toml not found");
    }

    if !book_dir.join("src").join("SUMMARY.md").is_file() {
        anyhow::bail!("Documentation SUMMARY.md not found");
    }

    // Clean only the documentation website output. Do not touch dist/pkg
    if site_dir.exists() {
        fs::remove_dir_all(&site_dir)?;
    }

    // Build manual mdBook documentation.
    run(Command::new("mdbook")
        .arg("build")
        .arg(&book_dir)
        .arg("--dest-dir")
        .arg(&site_dir)
        .current_dir(&repo))?;

    // Remove previous Rustdoc output to avoid stale files.
    run(Command::new("cargo")
        .args(["clean", "--doc", "--target-dir"])
        .arg(&target_dir)
        .current_dir(&repo))?;

    // Exclude xtask because it is repository tooling, not part of the Artemis public API.
    let mut rustdoc = Command::new("cargo");

    rustdoc
        .args([
            "doc",
            "--workspace",
            "--no-deps",
            "--exclude",
            "xtask",
            "--target",
            "wasm32-unknown-unknown",
            "--target-dir",
        ])
        .arg(&target_dir)
        .current_dir(&repo);

    // Enable the web-sys experimental WebGPU API configuration.
    append_env_flag(&mut rustdoc, "RUSTFLAGS", "--cfg=web_sys_unstable_apis");

    append_env_flag(&mut rustdoc, "RUSTDOCFLAGS", "--cfg=web_sys_unstable_apis");

    run(&mut rustdoc)?;

    if !rustdoc_output.is_dir() {
        anyhow::bail!("Rustdoc output directory was not generated");
    }

    copy_dir_all(&rustdoc_output, &rustdoc_site)?;
    write_rustdoc_index(&rustdoc_site)?;

    println!();
    println!("Documentation build complete.");
    println!("Website: {}", site_dir.display());
    println!("Rust API: {}", rustdoc_site.display());

    Ok(())
}

fn write_rustdoc_index(dir: &Path) -> Result<()> {
    fs::write(
        dir.join("index.html"),
        r#"<!doctype html><meta http-equiv="refresh" content="0; url=artemis_core/index.html">"#,
    )?;
    Ok(())
}

fn ensure_mdbook() -> Result<()> {
    let status = Command::new("mdbook")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();

    match status {
        Ok(status) if status.success() => Ok(()),
        _ => {
            anyhow::bail!("mdBook is not installed.\nInstall using:\ncargo install mdbook --locked")
        }
    }
}

fn append_env_flag(cmd: &mut Command, name: &str, flag: &str) {
    let existing = env::var(name).unwrap_or_default();

    if existing.split_whitespace().any(|part| part == flag) {
        cmd.env(name, existing);
    } else {
        let value = if existing.is_empty() {
            flag.to_string()
        } else {
            format!("{existing} {flag}")
        };

        cmd.env(name, value);
    }
}

fn clean() -> Result<()> {
    run(Command::new("cargo").args(["clean"]))?;

    let wasm_dist = repo_root().join("dist");
    let angular_assets = angular_assets_dir();

    if wasm_dist.exists() {
        fs::remove_dir_all(&wasm_dist)?;
    }

    if angular_assets.exists() {
        fs::remove_dir_all(&angular_assets)?;
    }

    Ok(())
}

fn build_wasm() -> Result<()> {
    ensure_wasm_pack()?;

    let repo = repo_root();

    let core_manifest = repo.join("artemis-runtime");

    let pkg_dir = repo.join("dist/pkg");
    let angular_dir = angular_assets_dir();

    if pkg_dir.exists() {
        fs::remove_dir_all(&pkg_dir)?;
    }

    fs::create_dir_all(&pkg_dir)?;
    fs::create_dir_all(&angular_dir)?;

    run(Command::new("wasm-pack")
        .args([
            "build",
            core_manifest.to_str().unwrap(),
            "--target",
            "web",
            "--out-dir",
        ])
        .arg(pkg_dir.as_os_str())
        .arg(if env::args().any(|a| a == "--release") {
            "--release"
        } else {
            "--dev"
        })
        .env(
            "RUSTFLAGS",
            "--cfg=web_sys_unstable_apis --remap-path-prefix=/mnt/d/=D:/",
        ))?;

    copy_dir_all(&pkg_dir, &angular_dir)?;

    println!();
    println!("WASM build complete");
    println!("Copied to Angular assets:");
    println!("{}", angular_dir.display());

    Ok(())
}

fn ensure_wasm_pack() -> Result<()> {
    let status = Command::new("wasm-pack")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();

    match status {
        Ok(s) if s.success() => Ok(()),
        _ => anyhow::bail!("wasm-pack not installed.\nInstall with:\ncargo install wasm-pack"),
    }
}

fn run(cmd: &mut Command) -> Result<()> {
    println!("Running: {:?}", cmd);

    let status = cmd.status().context("failed to execute command")?;

    if !status.success() {
        anyhow::bail!("command failed");
    }

    Ok(())
}

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf()
}

fn angular_assets_dir() -> PathBuf {
    repo_root().join("../../client/src/assets/wasm")
}

fn copy_dir_all(src: impl AsRef<Path>, dst: impl AsRef<Path>) -> Result<()> {
    fs::create_dir_all(&dst)?;

    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;

        let dst_path = dst.as_ref().join(entry.file_name());

        if ty.is_dir() {
            copy_dir_all(entry.path(), dst_path)?;
        } else {
            fs::copy(entry.path(), dst_path)?;
        }
    }

    Ok(())
}
