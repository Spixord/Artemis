import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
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
  private customHDRI: THREE.Texture | null = null;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private defaultHDRI: THREE.Texture | null = null;
  private customHDRIFileSubject = new BehaviorSubject<File | null>(null);
  private useCustomHDRISubject = new BehaviorSubject<boolean>(false);
  private currentEnvMapSubject = new BehaviorSubject<THREE.Texture | null>(
    null,
  );

  private defaultEnvironmentConfig: EnvironmentMapConfig = {
    intensity: 1.0,
    rotation: 0,
    backgroundIntensity: 1.0,
    backgroundRotation: 0,
    strength: 1.0,
    worldOpacity: 0,
    blur: 0.5,
    showBackground: true,
  };
  private customEnvironmentConfig: EnvironmentMapConfig = {
    intensity: 1.0,
    rotation: 0,
    backgroundIntensity: 1.0,
    backgroundRotation: 0,
    strength: 1.0,
    worldOpacity: 1.0,
    blur: 0.5,
    showBackground: true,
  };
  private environmentConfigSubject = new BehaviorSubject<EnvironmentMapConfig>(
    this.environmentConfig,
  );

  public environmentConfig$ = this.environmentConfigSubject.asObservable();

  constructor() {
    super();
  }

  public get currentEnvMapSubject$(): Observable<THREE.Texture | null> {
    return this.currentEnvMapSubject.asObservable();
  }

  /**
   * Initialize the HDRIService with a renderer for PMREM generation
   */
  public initialize(renderer: THREE.WebGLRenderer): void {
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
  public deinitialize(): void {
    if (this.pmremGenerator) {
      this.pmremGenerator.dispose();
      this.pmremGenerator = null;
    }
    const currentEnvMap = this.currentEnvMapSubject.value;
    if (
      currentEnvMap &&
      currentEnvMap !== this.defaultHDRI &&
      currentEnvMap !== this.customHDRI
    ) {
      currentEnvMap.dispose();
    }
    this.currentEnvMapSubject.next(null);
  }

  /**
   * Check if HDRIService is initialized
   */
  public isInitialized(): boolean {
    return this.pmremGenerator !== null;
  }

  private get environmentConfig(): EnvironmentMapConfig {
    return this.getCurrentUseCustomHDRI()
      ? this.customEnvironmentConfig
      : this.defaultEnvironmentConfig;
  }

  public toggleCustomHDRI(useCustom: boolean): void {
    this.useCustomHDRISubject.next(useCustom);
    if (useCustom && this.getCurrentUseCustomHDRI()) {
      this.setEnvironmentMap(this.customHDRI);
      this.environmentConfigSubject.next(this.customEnvironmentConfig);
    } else {
      this.setEnvironmentMap(this.defaultHDRI);
      this.environmentConfigSubject.next(this.defaultEnvironmentConfig);
    }
  }

  public updateEnvironmentConfig(config: Partial<EnvironmentMapConfig>): void {
    if (this.getCurrentUseCustomHDRI()) {
      this.customEnvironmentConfig = {
        ...this.customEnvironmentConfig,
        ...config,
      };
      this.environmentConfigSubject.next(this.customEnvironmentConfig);
    } else {
      this.defaultEnvironmentConfig = {
        ...this.defaultEnvironmentConfig,
        ...config,
      };
      this.environmentConfigSubject.next(this.defaultEnvironmentConfig);
    }
  }

  public resetToDefaultEnvironment(): void {
    this.defaultEnvironmentConfig = {
      intensity: 1.0,
      rotation: 0,
      backgroundIntensity: 1.0,
      backgroundRotation: 0,
      strength: 1.0,
      worldOpacity: 0.0,
      blur: 0.5,
      showBackground: true,
    };

    this.customEnvironmentConfig = {
      intensity: 1.0,
      rotation: 0,
      backgroundIntensity: 1.0,
      backgroundRotation: 0,
      strength: 1.0,
      worldOpacity: 1.0,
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

  public async loadCustomHDRI(file: File): Promise<void> {
    try {
      const url = URL.createObjectURL(file);
      const envMap = await this.loadHDRIFromPath(url);

      if (this.customHDRI) {
        this.customHDRI.dispose();
      }

      this.customHDRI = envMap;
      this.customHDRIFileSubject.next(file);
      URL.revokeObjectURL(url);
      if (this.useCustomHDRISubject.value) {
        this.setEnvironmentMap(this.customHDRI);
        this.environmentConfigSubject.next(this.customEnvironmentConfig);
      }
    } catch (error) {
      console.error('Failed to load custom HDRI:', error);
      throw error;
    }
  }

  public getCurrentCustomHDRIFile(): File | null {
    return this.customHDRIFileSubject.value;
  }

  public getCurrentUseCustomHDRI(): boolean {
    return this.useCustomHDRISubject.value;
  }

  /**
   * Check if custom HDRI is loaded
   */
  public hasCustomHDRI(): boolean {
    return this.customHDRI !== null;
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
   * Set environment map
   */
  setEnvironmentMap(envMap: THREE.Texture | null): void {
    const currentEnvMap = this.currentEnvMapSubject.value;
    if (
      currentEnvMap &&
      currentEnvMap !== this.defaultHDRI &&
      currentEnvMap !== this.customHDRI
    ) {
      currentEnvMap.dispose();
    }

    this.currentEnvMapSubject.next(envMap);
    this.viewportShadingService.setEnvironmentMap(envMap);
  }

  /**
   * Update environment for all user models in the scene
   */
  public updateUserModelsEnvironment(scene: THREE.Scene): void {
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh && (object as any).isUserModel) {
        this.applyEnvironmentToMaterial(object.material);
      }
    });
  }

  /**
   * Apply environment to scene
   */
  applyEnvironmentToScene(scene: THREE.Scene): void {
    if (!this.isInitialized() || !this.currentEnvMapSubject.value) return;

    scene.environment = this.currentEnvMapSubject.value;

    const existingBackground = scene.getObjectByName('__background_sphere__');
    if (existingBackground) {
      scene.remove(existingBackground);
    }

    if (
      this.environmentConfig.showBackground &&
      this.environmentConfig.worldOpacity > 0
    ) {
      scene.background = this.currentEnvMapSubject.value;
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
  }

  /**
   * Apply environment map to material(s)
   */
  public applyEnvironmentToMaterial(
    material: THREE.Material | THREE.Material[],
  ): void {
    if (!this.currentEnvMapSubject.value) return;

    const materials = Array.isArray(material) ? material : [material];

    materials.forEach((mat) => {
      if (mat instanceof THREE.MeshStandardMaterial) {
        (mat as any).envMap = this.currentEnvMapSubject.value;

        const effectiveIntensity =
          this.environmentConfig.strength * this.environmentConfig.intensity;

        if (mat instanceof THREE.MeshStandardMaterial) {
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
  public removeEnvironmentFromMaterial(
    material: THREE.Material | THREE.Material[],
  ): void {
    const materials = Array.isArray(material) ? material : [material];

    materials.forEach((mat) => {
      if (mat instanceof THREE.MeshStandardMaterial) {
        (mat as any).envMap = null;

        if ('envMapIntensity' in mat) {
          (mat as any).envMapIntensity = 1;
        }

        mat.needsUpdate = true;
      }
    });
  }

  /**
   * Dispose of all resources
   */
  public dispose(): void {
    if (this.defaultHDRI) {
      this.defaultHDRI.dispose();
    }

    if (this.customHDRI) {
      this.customHDRI.dispose();
    }

    this.currentEnvMapSubject.complete();
    this.environmentConfigSubject.complete();
    this.customHDRIFileSubject.complete();
    this.useCustomHDRISubject.complete();
    this.deinitialize();
  }

  override ngOnDestroy(): void {
    this.dispose();
    super.ngOnDestroy();
  }
}
