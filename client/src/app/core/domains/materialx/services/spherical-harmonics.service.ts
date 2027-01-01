import { Injectable } from '@angular/core';

export class Vector3 {
  constructor(
    public x: number,
    public y: number,
    public z: number,
  ) {}

  dot(other: Vector3): number {
    return this.x * other.x + this.y * other.y + this.z * other.z;
  }

  getNormalized(): Vector3 {
    const len = Math.sqrt(this.dot(this));
    return new Vector3(this.x / len, this.y / len, this.z / len);
  }
}

export class Color3 {
  constructor(
    public r: number,
    public g: number,
    public b: number,
  ) {}

  dot(other: Color3): number {
    return this.r * other.r + this.g * other.g + this.b * other.b;
  }

  multiply(scalar: number): Color3 {
    return new Color3(this.r * scalar, this.g * scalar, this.b * scalar);
  }

  add(other: Color3): Color3 {
    return new Color3(this.r + other.r, this.g + other.g, this.b + other.b);
  }
}

export class Color4 {
  constructor(
    public r: number,
    public g: number,
    public b: number,
    public a: number = 1.0,
  ) {}
}

export type Sh3ScalarCoeffs = number[]; // 9 coefficients
export type Sh3ColorCoeffs = Color3[]; // 9 Color3 coefficients

@Injectable({
  providedIn: 'root',
})
export class SphericalHarmonicsService {
  private readonly PI = Math.PI;

  private readonly BASIS_CONSTANT_0 = Math.sqrt(1.0 / (4.0 * this.PI));
  private readonly BASIS_CONSTANT_1 = Math.sqrt(3.0 / (4.0 * this.PI));
  private readonly BASIS_CONSTANT_2 = Math.sqrt(15.0 / (4.0 * this.PI));
  private readonly BASIS_CONSTANT_3 = Math.sqrt(5.0 / (16.0 * this.PI));
  private readonly BASIS_CONSTANT_4 = Math.sqrt(15.0 / (16.0 * this.PI));

  private readonly COSINE_CONSTANT_0 = 1.0;
  private readonly COSINE_CONSTANT_1 = 2.0 / 3.0;
  private readonly COSINE_CONSTANT_2 = 1.0 / 4.0;

  private readonly LUMA_COEFFS_REC709 = new Color3(0.2126, 0.7152, 0.0722);

  /**
   * Project an environment map to third-order SH
   * @param imageData Float32Array of HDR image data (RGBA)
   * @param width Image width
   * @param height Image height
   * @param irradiance If true, convolve by clamped cosine kernel for irradiance
   * @returns SH coefficients as array of 9 Color3 values
   */
  projectEnvironment(
    imageData: Float32Array,
    width: number,
    height: number,
    irradiance: boolean = false,
  ): Sh3ColorCoeffs {
    const shEnv: Sh3ColorCoeffs = Array(9)
      .fill(null)
      .map(() => new Color3(0, 0, 0));

    for (let y = 0; y < height; y++) {
      const theta = this.imageYToTheta(y, height);
      const texelWeight = this.texelSolidAngle(y, width, height);

      for (let x = 0; x < width; x++) {
        // Sample the color at these coordinates
        const color = this.getTexelColor(imageData, x, y, width, height);

        // Compute the direction vector
        const phi = this.imageXToPhi(x, width);
        const dir = this.sphericalToCartesian(theta, phi);

        // Evaluate the given direction as SH coefficients
        const shDir = this.evalDirection(dir);

        // Combine color with texel weight
        const weightedColor = new Color3(
          color.r * texelWeight,
          color.g * texelWeight,
          color.b * texelWeight,
        );

        // Update coefficients for the influence of this texel
        for (let i = 0; i < 9; i++) {
          shEnv[i] = shEnv[i].add(weightedColor.multiply(shDir[i]));
        }
      }
    }

    // Apply irradiance convolution if requested
    if (irradiance) {
      shEnv[0] = shEnv[0].multiply(this.COSINE_CONSTANT_0);
      shEnv[1] = shEnv[1].multiply(this.COSINE_CONSTANT_1);
      shEnv[2] = shEnv[2].multiply(this.COSINE_CONSTANT_1);
      shEnv[3] = shEnv[3].multiply(this.COSINE_CONSTANT_1);
      shEnv[4] = shEnv[4].multiply(this.COSINE_CONSTANT_2);
      shEnv[5] = shEnv[5].multiply(this.COSINE_CONSTANT_2);
      shEnv[6] = shEnv[6].multiply(this.COSINE_CONSTANT_2);
      shEnv[7] = shEnv[7].multiply(this.COSINE_CONSTANT_2);
      shEnv[8] = shEnv[8].multiply(this.COSINE_CONSTANT_2);
    }

    return shEnv;
  }

  /**
   * Compute dominant light direction and color from environment
   * @param imageData Float32Array of HDR image data
   * @param width Image width
   * @param height Image height
   * @returns Object with lightDir (Vector3) and lightColor (Color3)
   */
  computeDominantLight(
    imageData: Float32Array,
    width: number,
    height: number,
  ): { lightDir: Vector3; lightColor: Color3 } {
    // Project the environment to spherical harmonics
    const shEnv = this.projectEnvironment(imageData, width, height, false);

    // Handle empty environments
    const isZero = shEnv.every((c) => c.r === 0 && c.g === 0 && c.b === 0);
    if (isZero) {
      return {
        lightDir: new Vector3(0, -1, 0),
        lightColor: new Color3(0, 0, 0),
      };
    }

    // Compute the dominant light direction
    const dir = new Vector3(
      shEnv[3].dot(this.LUMA_COEFFS_REC709),
      shEnv[1].dot(this.LUMA_COEFFS_REC709),
      shEnv[2].dot(this.LUMA_COEFFS_REC709),
    ).getNormalized();

    // Evaluate the dominant direction as spherical harmonics
    const shDir = this.evalDirection(dir);
    const vDir = [shDir[0], shDir[1], shDir[2], shDir[3]];

    // Compute the dominant light color
    const vEnvR = [shEnv[0].r, shEnv[1].r, shEnv[2].r, shEnv[3].r];
    const vEnvG = [shEnv[0].g, shEnv[1].g, shEnv[2].g, shEnv[3].g];
    const vEnvB = [shEnv[0].b, shEnv[1].b, shEnv[2].b, shEnv[3].b];

    const dotProduct = (a: number[], b: number[]): number =>
      a.reduce((sum, val, i) => sum + val * b[i], 0);

    const vDirDot = dotProduct(vDir, vDir);
    const color = new Color3(
      Math.max(dotProduct(vDir, vEnvR), 0.0) / vDirDot,
      Math.max(dotProduct(vDir, vEnvG), 0.0) / vDirDot,
      Math.max(dotProduct(vDir, vEnvB), 0.0) / vDirDot,
    );

    return { lightDir: dir, lightColor: color };
  }

  /**
   * Get texel color from image data
   */
  private getTexelColor(
    imageData: Float32Array,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Color4 {
    const idx = (y * width + x) * 4;
    return new Color4(
      imageData[idx] || 0,
      imageData[idx + 1] || 0,
      imageData[idx + 2] || 0,
      imageData[idx + 3] !== undefined ? imageData[idx + 3] : 1.0,
    );
  }

  /**
   * Convert image X coordinate to phi angle
   */
  private imageXToPhi(x: number, width: number): number {
    return (2.0 * this.PI * (x + 0.5)) / width;
  }

  /**
   * Convert image Y coordinate to theta angle
   */
  private imageYToTheta(y: number, height: number): number {
    return (this.PI * (y + 0.5)) / height;
  }

  /**
   * Convert spherical coordinates to Cartesian
   */
  private sphericalToCartesian(theta: number, phi: number): Vector3 {
    const r = Math.sin(theta);
    return new Vector3(-r * Math.sin(phi), -Math.cos(theta), r * Math.cos(phi));
  }

  /**
   * Calculate solid angle of a texel in lat-long environment map
   */
  private texelSolidAngle(y: number, width: number, height: number): number {
    const dTheta =
      Math.cos((y * this.PI) / height) - Math.cos(((y + 1) * this.PI) / height);
    const dPhi = (2.0 * this.PI) / width;
    return dTheta * dPhi;
  }

  /**
   * Evaluate spherical harmonic basis functions for a direction
   */
  private evalDirection(dir: Vector3): Sh3ScalarCoeffs {
    const x = dir.x;
    const y = dir.y;
    const z = dir.z;

    return [
      this.BASIS_CONSTANT_0,
      this.BASIS_CONSTANT_1 * y,
      this.BASIS_CONSTANT_1 * z,
      this.BASIS_CONSTANT_1 * x,
      this.BASIS_CONSTANT_2 * x * y,
      this.BASIS_CONSTANT_2 * y * z,
      this.BASIS_CONSTANT_3 * (3.0 * z * z - 1.0),
      this.BASIS_CONSTANT_2 * x * z,
      this.BASIS_CONSTANT_4 * (x * x - y * y),
    ];
  }

  /**
   * Normalize environment map by total radiance
   * @param imageData Float32Array of HDR image data
   * @param width Image width
   * @param height Image height
   * @param envRadiance Target environment radiance
   * @param maxTexelRadiance Maximum radiance per texel
   * @returns Normalized image data as Float32Array
   */
  normalizeEnvironment(
    imageData: Float32Array,
    width: number,
    height: number,
    envRadiance: number,
    maxTexelRadiance: number,
  ): Float32Array {
    // Compute the radiance of the original environment map
    let origEnvRadiance = 0.0;

    for (let y = 0; y < height; y++) {
      const texelWeight = this.texelSolidAngle(y, width, height);

      for (let x = 0; x < width; x++) {
        // Sample the color at these coordinates
        let color = this.getTexelColor(imageData, x, y, width, height);

        // Apply maximum texel radiance
        const texelRadiance = new Color3(color.r, color.g, color.b).dot(
          this.LUMA_COEFFS_REC709,
        );

        if (texelRadiance > maxTexelRadiance) {
          const scale = maxTexelRadiance / texelRadiance;
          color = new Color4(
            color.r * scale,
            color.g * scale,
            color.b * scale,
            color.a,
          );
        }

        // Combine color with texel weight
        const weightedColor = new Color3(
          color.r * texelWeight,
          color.g * texelWeight,
          color.b * texelWeight,
        );

        // Add to environment radiance
        const texelContribution = weightedColor.dot(this.LUMA_COEFFS_REC709);
        origEnvRadiance += texelContribution;
      }
    }

    // Generate the normalized map
    const normEnv = new Float32Array(width * height * 4);
    const envNormFactor = origEnvRadiance ? envRadiance / origEnvRadiance : 1.0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // Sample the color at these coordinates
        let color = this.getTexelColor(imageData, x, y, width, height);

        // Apply maximum texel radiance
        const texelRadiance = new Color3(color.r, color.g, color.b).dot(
          this.LUMA_COEFFS_REC709,
        );

        if (texelRadiance > maxTexelRadiance) {
          const scale = maxTexelRadiance / texelRadiance;
          color = new Color4(
            color.r * scale,
            color.g * scale,
            color.b * scale,
            color.a,
          );
        }

        // Store the normalized color
        const idx = (y * width + x) * 4;
        normEnv[idx] = color.r * envNormFactor;
        normEnv[idx + 1] = color.g * envNormFactor;
        normEnv[idx + 2] = color.b * envNormFactor;
        normEnv[idx + 3] = color.a;
      }
    }

    return normEnv;
  }

  /**
   * Render environment from SH coefficients
   * @param shEnv SH coefficients
   * @param width Output width
   * @param height Output height
   * @returns Rendered environment as Float32Array
   */
  renderEnvironment(
    shEnv: Sh3ColorCoeffs,
    width: number,
    height: number,
  ): Float32Array {
    const env = new Float32Array(width * height * 4);

    for (let y = 0; y < height; y++) {
      const theta = this.imageYToTheta(y, height);

      for (let x = 0; x < width; x++) {
        // Compute the direction vector
        const phi = this.imageXToPhi(x, width);
        const dir = this.sphericalToCartesian(theta, phi);

        // Evaluate the given direction as SH coefficients
        const shDir = this.evalDirection(dir);

        // Compute the signal color in this direction
        let signalColor = new Color3(0, 0, 0);
        for (let i = 0; i < 9; i++) {
          signalColor = signalColor.add(shEnv[i].multiply(shDir[i]));
        }

        // Clamp the color and store as an environment texel
        const idx = (y * width + x) * 4;
        env[idx] = Math.max(signalColor.r, 0.0);
        env[idx + 1] = Math.max(signalColor.g, 0.0);
        env[idx + 2] = Math.max(signalColor.b, 0.0);
        env[idx + 3] = 1.0;
      }
    }

    return env;
  }

  /**
   * Render reference irradiance map (brute force convolution)
   * @param imageData Float32Array of HDR image data
   * @param width Input width
   * @param height Input height
   * @param outWidth Output width
   * @param outHeight Output height
   * @param onProgress Optional progress callback (row, totalRows)
   * @returns Rendered irradiance map as Float32Array
   */
  renderReferenceIrradiance(
    imageData: Float32Array,
    width: number,
    height: number,
    outWidth: number,
    outHeight: number,
    onProgress?: (row: number, total: number) => void,
  ): Float32Array {
    const outImage = new Float32Array(outWidth * outHeight * 4);

    // Iterate through output texels
    for (let outY = 0; outY < outHeight; outY++) {
      if (onProgress) {
        onProgress(outY, outHeight);
      }

      const outTheta = this.imageYToTheta(outY, outHeight);

      for (let outX = 0; outX < outWidth; outX++) {
        // Compute the output direction vector
        const outPhi = this.imageXToPhi(outX, outWidth);
        const outDir = this.sphericalToCartesian(outTheta, outPhi);

        // Initialize output texel color
        let outColor = new Color3(0, 0, 0);

        // Iterate through input texels
        for (let inY = 0; inY < height; inY++) {
          const inTheta = this.imageYToTheta(inY, height);

          // Early skip if texel is on opposite hemisphere
          if (Math.abs(inTheta - outTheta) >= this.PI / 2.0) {
            continue;
          }

          const inTexelWeight = this.texelSolidAngle(inY, width, height);

          for (let inX = 0; inX < width; inX++) {
            // Compute the input direction vector
            const inPhi = this.imageXToPhi(inX, width);
            const inDir = this.sphericalToCartesian(inTheta, inPhi);

            // Compute the cosine weight
            const cosineWeight = inDir.dot(outDir);
            if (cosineWeight <= 0.0) {
              continue;
            }

            // Sample the input environment at these coordinates
            const envColor = this.getTexelColor(
              imageData,
              inX,
              inY,
              width,
              height,
            );

            // Apply the influence of this input texel
            const contribution = new Color3(
              envColor.r,
              envColor.g,
              envColor.b,
            ).multiply(inTexelWeight * cosineWeight);
            outColor = outColor.add(contribution);
          }
        }

        // Normalize and store the output texel
        const idx = (outY * outWidth + outX) * 4;
        outImage[idx] = outColor.r / this.PI;
        outImage[idx + 1] = outColor.g / this.PI;
        outImage[idx + 2] = outColor.b / this.PI;
        outImage[idx + 3] = 1.0;
      }
    }

    return outImage;
  }

  /**
   * Convert SH coefficients to a format suitable for shader uniforms
   * Returns a flat array of 27 numbers (9 coefficients * 3 RGB values)
   */
  shCoeffsToArray(shCoeffs: Sh3ColorCoeffs): number[] {
    const result: number[] = [];
    for (const coeff of shCoeffs) {
      result.push(coeff.r, coeff.g, coeff.b);
    }
    return result;
  }

  /**
   * Convert flat array back to SH coefficients
   */
  arrayToShCoeffs(arr: number[]): Sh3ColorCoeffs {
    const result: Sh3ColorCoeffs = [];
    for (let i = 0; i < arr.length; i += 3) {
      result.push(new Color3(arr[i], arr[i + 1], arr[i + 2]));
    }
    return result;
  }

  /**
   * Split image by luminance threshold
   * Returns underflow (below threshold) and overflow (above threshold) images
   */
  splitByLuminance(
    imageData: Float32Array,
    width: number,
    height: number,
    luminanceThreshold: number,
  ): { underflow: Float32Array; overflow: Float32Array } {
    const underflow = new Float32Array(width * height * 4);
    const overflow = new Float32Array(width * height * 4);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const envColor = this.getTexelColor(imageData, x, y, width, height);

        const underflowColor = new Color4(
          Math.min(envColor.r, luminanceThreshold),
          Math.min(envColor.g, luminanceThreshold),
          Math.min(envColor.b, luminanceThreshold),
          1.0,
        );

        const overflowColor = new Color4(
          Math.max(envColor.r - underflowColor.r, 0.0),
          Math.max(envColor.g - underflowColor.g, 0.0),
          Math.max(envColor.b - underflowColor.b, 0.0),
          1.0,
        );

        const idx = (y * width + x) * 4;
        underflow[idx] = underflowColor.r;
        underflow[idx + 1] = underflowColor.g;
        underflow[idx + 2] = underflowColor.b;
        underflow[idx + 3] = underflowColor.a;

        overflow[idx] = overflowColor.r;
        overflow[idx + 1] = overflowColor.g;
        overflow[idx + 2] = overflowColor.b;
        overflow[idx + 3] = overflowColor.a;
      }
    }

    return { underflow, overflow };
  }

  /**
   * Split environment into indirect lighting and directional light
   * @param envRadianceMap Environment radiance map image data
   * @param width Image width
   * @param height Image height
   * @param splitRadiance Luminance threshold for splitting
   * @returns Object with indirectMap and lightParams
   */
  splitDirectLight(
    envRadianceMap: Float32Array,
    width: number,
    height: number,
    splitRadiance = 16.0,
  ): {
    indirectMap: Float32Array;
    lightParams: {
      direction: { x: number; y: number; z: number };
      color: { r: number; g: number; b: number };
      intensity: number;
    };
  } {
    // Split the environment map by luminance
    const imagePair = this.splitByLuminance(
      envRadianceMap,
      width,
      height,
      splitRadiance,
    );

    // Compute dominant light from the overflow (bright) portion
    const { lightDir, lightColor } = this.computeDominantLight(
      imagePair.overflow,
      width,
      height,
    );

    // Calculate light intensity as the maximum color channel
    let lightIntensity = Math.max(
      Math.max(lightColor.r, lightColor.g),
      lightColor.b,
    );

    // Normalize light color by intensity
    const normalizedLightColor =
      lightIntensity > 0
        ? new Color3(
            lightColor.r / lightIntensity,
            lightColor.g / lightIntensity,
            lightColor.b / lightIntensity,
          )
        : lightColor;

    return {
      indirectMap: imagePair.underflow,
      lightParams: {
        direction: {
          x: lightDir.x,
          y: lightDir.y,
          z: lightDir.z,
        },
        color: {
          r: normalizedLightColor.r,
          g: normalizedLightColor.g,
          b: normalizedLightColor.b,
        },
        intensity: lightIntensity,
      },
    };
  }
}
