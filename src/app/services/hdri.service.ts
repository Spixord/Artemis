import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import * as THREE from 'three';
import { BaseThreeService } from '@services/base-three.service';
import { EnvironmentMapConfig } from '@interfaces/hdri-environment';
import { RGBELoader, EXRLoader } from 'three-stdlib';
import { ViewportShadingService } from '@services/viewport-shading.service';

@Injectable({
  providedIn: 'root',
})
export class HDRIService extends BaseThreeService {
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly HDRI_PATH = './assets/hdri/default-4k.hdr';

  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private currentEnvMap: THREE.Texture | null = null;
  private defaultHDRI: THREE.Texture | null = null;
  private environmentConfig: EnvironmentMapConfig = {
    intensity: 1.0,
    rotation: 0,
    backgroundIntensity: 1.0,
    backgroundRotation: 0,
    strength: 1.0,
    worldOpacity: 0,
    blur: 0,
    showBackground: true,
  };

  private environmentMapSubject = new BehaviorSubject<THREE.Texture | null>(
    null,
  );
  private environmentConfigSubject = new BehaviorSubject<EnvironmentMapConfig>(
    this.environmentConfig,
  );

  public environmentMap$ = this.environmentMapSubject.asObservable();
  public environmentConfig$ = this.environmentConfigSubject.asObservable();

  constructor() {
    super();
  }

  /**
   * Initialize the HDRIService with a renderer for PMREM generation
   */
  initialize(renderer: THREE.WebGLRenderer): void {
    if (this.pmremGenerator) {
      this.pmremGenerator.dispose();
    }

    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.loadDefaultHDRI();
  }

  /**
   * Deinitialize the HDRIService and clean up PMREM resources
   */
  deinitialize(): void {
    if (this.pmremGenerator) {
      this.pmremGenerator.dispose();
      this.pmremGenerator = null;
    }
    if (this.currentEnvMap && this.currentEnvMap !== this.defaultHDRI) {
      this.currentEnvMap.dispose();
    }
    this.currentEnvMap = null;
    this.environmentMapSubject.next(null);
  }

  /**
   * Check if HDRIService is initialized
   */
  isInitialized(): boolean {
    return this.pmremGenerator !== null;
  }

  /**
   * Load default HDRI environment
   */
  private loadDefaultHDRI(): void {
    this.loadHDRIFromPath(this.HDRI_PATH)
      .then((envMap) => {
        this.setEnvironmentMap(envMap);
        this.defaultHDRI = envMap;
      })
      .catch((error) => {
        console.error('Failed to load default HDRI', error);
      });
  }

  /**
   * Load HDRI from file path
   */
  private async loadHDRIFromPath(path: string): Promise<THREE.Texture> {
    const isEXR = path.toLowerCase().endsWith('.exr');
    const loader = isEXR ? new EXRLoader() : new RGBELoader();

    const texture = await new Promise<THREE.Texture>((resolve, reject) => {
      loader.load(
        path,
        (texture) => {
          texture.mapping = THREE.EquirectangularReflectionMapping;
          resolve(texture);
        },
        undefined,
        reject,
      );
    });

    if (!this.pmremGenerator) {
      throw new Error('PMREM generator not initialized');
    }

    const envMap = this.pmremGenerator.fromEquirectangular(texture).texture;
    texture.dispose();
    return envMap;
  }

  /**
   * Load HDRI environment map from URL
   */
  async loadHDRIEnvironment(url?: string): Promise<void> {
    if (url) {
      try {
        const envMap = await this.loadHDRIFromPath(url);
        this.setEnvironmentMap(envMap);
      } catch (error) {
        console.error('Failed to load HDRI from URL:', url, error);
        this.loadDefaultHDRI();
      }
    } else {
      this.loadDefaultHDRI();
    }
  }

  /**
   * Set environment map
   */
  setEnvironmentMap(envMap: THREE.Texture | null): void {
    if (this.currentEnvMap && this.currentEnvMap !== this.defaultHDRI) {
      this.currentEnvMap.dispose();
    }

    this.currentEnvMap = envMap;
    this.environmentMapSubject.next(envMap);
    this.viewportShadingService.setEnvironmentMap(envMap);
  }

  /**
   * Get current environment map
   */
  getCurrentEnvironmentMap(): THREE.Texture | null {
    return this.currentEnvMap;
  }

  /**
   * Update environment configuration
   */
  updateEnvironmentConfig(config: Partial<EnvironmentMapConfig>): void {
    this.environmentConfig = { ...this.environmentConfig, ...config };
    this.environmentConfigSubject.next(this.environmentConfig);
  }

  /**
   * Get current environment configuration
   */
  getEnvironmentConfig(): EnvironmentMapConfig {
    return { ...this.environmentConfig };
  }

  /**
   * Apply environment to scene
   */
  applyEnvironmentToScene(scene: THREE.Scene): void {
    if (!this.isInitialized() || !this.currentEnvMap) return;

    scene.environment = this.currentEnvMap;
    this.createHDRIBasedLighting(scene);

    // Remove existing background
    const existingBackground = scene.getObjectByName('__background_sphere__');
    if (existingBackground) {
      scene.remove(existingBackground);
    }

    // Set background if enabled
    if (
      this.environmentConfig.showBackground &&
      this.environmentConfig.worldOpacity > 0
    ) {
      if (this.environmentConfig.blur > 0) {
        const blurredTexture = this.createBlurredTexture(
          this.currentEnvMap,
          this.environmentConfig.blur,
        );
        scene.background = blurredTexture;
      } else {
        scene.background = this.currentEnvMap;
      }

      if (scene.background) {
        scene.background.minFilter = THREE.LinearFilter;
        scene.background.magFilter = THREE.LinearFilter;
        scene.background.generateMipmaps = false;
      }
    } else {
      scene.background = null;
    }
  }

  /**
   * Remove environment from scene
   */
  removeEnvironmentFromScene(scene: THREE.Scene): void {
    scene.environment = null;
    scene.background = null;

    const existingBackground = scene.getObjectByName('__background_sphere__');
    if (existingBackground) {
      scene.remove(existingBackground);
    }

    const existingHDRILight = scene.getObjectByName('__hdri_light__');
    if (existingHDRILight) {
      scene.remove(existingHDRILight);
    }
  }

  /**
   * Apply environment map to material(s)
   */
  applyEnvironmentToMaterial(
    material: THREE.Material | THREE.Material[],
  ): void {
    if (!this.currentEnvMap) return;

    const materials = Array.isArray(material) ? material : [material];

    materials.forEach((mat) => {
      // Only apply environment maps to materials that support them
      if (
        mat instanceof THREE.MeshStandardMaterial ||
        mat instanceof THREE.MeshPhysicalMaterial ||
        mat instanceof THREE.MeshLambertMaterial ||
        mat instanceof THREE.MeshPhongMaterial
      ) {
        (mat as any).envMap = this.currentEnvMap;

        const effectiveIntensity =
          this.environmentConfig.strength * this.environmentConfig.intensity;

        if (
          mat instanceof THREE.MeshStandardMaterial ||
          mat instanceof THREE.MeshPhysicalMaterial
        ) {
          mat.envMapIntensity = effectiveIntensity;
        } else if ('envMapIntensity' in mat) {
          (mat as any).envMapIntensity = effectiveIntensity;
        }

        mat.needsUpdate = true;
      }
    });
  }

  /**
   * Remove environment map from material(s)
   */
  removeEnvironmentFromMaterial(
    material: THREE.Material | THREE.Material[],
  ): void {
    const materials = Array.isArray(material) ? material : [material];

    materials.forEach((mat) => {
      if (
        mat instanceof THREE.MeshStandardMaterial ||
        mat instanceof THREE.MeshPhysicalMaterial ||
        mat instanceof THREE.MeshLambertMaterial ||
        mat instanceof THREE.MeshPhongMaterial
      ) {
        (mat as any).envMap = null;

        if ('envMapIntensity' in mat) {
          (mat as any).envMapIntensity = 1;
        }

        mat.needsUpdate = true;
      }
    });
  }

  /**
   * Reset to default environment
   */
  resetToDefaultEnvironment(): void {
    this.environmentConfig = {
      intensity: 1.0,
      rotation: 0,
      backgroundIntensity: 1.0,
      backgroundRotation: 0,
      strength: 1.0,
      worldOpacity: 0.0,
      blur: 0.5,
      showBackground: true,
    };

    this.environmentConfigSubject.next(this.environmentConfig);

    if (this.defaultHDRI) {
      this.setEnvironmentMap(this.defaultHDRI);
    } else {
      this.loadDefaultHDRI();
    }
  }

  /**
   * Create blurred texture for background
   */
  private createBlurredTexture(
    texture: THREE.Texture,
    blurAmount: number,
  ): THREE.Texture {
    const canvas = document.createElement('canvas');
    const size = Math.min(texture.image.width || 512, 512);
    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext('2d')!;
    ctx.filter = `blur(${blurAmount * 10}px)`;

    if (texture.image) {
      ctx.drawImage(texture.image, 0, 0, size, size);
    }

    const blurredTexture = new THREE.CanvasTexture(canvas);
    blurredTexture.mapping = THREE.EquirectangularReflectionMapping;

    return blurredTexture;
  }

  /**
   * Create directional light from HDRI for shadow casting
   */
  private createHDRIBasedLighting(scene: THREE.Scene): void {
    // Remove existing HDRI lights
    const existingHDRILight = scene.getObjectByName('__hdri_light__');
    if (existingHDRILight) {
      scene.remove(existingHDRILight);
    }

    // Create a directional light that mimics the HDRI's main light direction
    const directionalLight = new THREE.DirectionalLight(0xffffff, 2.0);
    directionalLight.name = '__hdri_light__';

    // Position the light to come from above-front-right (typical HDRI setup)
    directionalLight.position.set(10, 10, 5);
    directionalLight.target.position.set(0, 0, 0);

    // Enable shadows
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 50;
    directionalLight.shadow.camera.left = -10;
    directionalLight.shadow.camera.right = 10;
    directionalLight.shadow.camera.top = 10;
    directionalLight.shadow.camera.bottom = -10;
    directionalLight.shadow.bias = -0.0001;

    scene.add(directionalLight);
    scene.add(directionalLight.target);
  }

  /**
   * Dispose of all resources
   */
  public dispose(): void {
    if (this.currentEnvMap && this.currentEnvMap !== this.defaultHDRI) {
      this.currentEnvMap.dispose();
    }

    if (this.defaultHDRI) {
      this.defaultHDRI.dispose();
    }

    this.environmentMapSubject.complete();
    this.environmentConfigSubject.complete();
    this.deinitialize();
  }

  override ngOnDestroy(): void {
    this.dispose();
    super.ngOnDestroy();
  }
}
