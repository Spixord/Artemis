import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';
import { BaseThreeService } from '@services/base-three.service';

export type ShadingMode = 'solid' | 'wireframe' | 'material' | 'rendered';

@Injectable({
  providedIn: 'root',
})
export class ViewportShadingService extends BaseThreeService {
  private currentModeSubject = new BehaviorSubject<ShadingMode>('solid');
  public currentMode$ = this.currentModeSubject.asObservable();

  private originalMaterials = new Map<
    THREE.Object3D,
    THREE.Material | THREE.Material[]
  >();
  private matcapTexture: THREE.Texture | null = null;
  private matcapMaterialCache = new Map<string, THREE.MeshMatcapMaterial>();
  private modifiedMaterials = new Map<
    THREE.Object3D,
    THREE.Material | THREE.Material[]
  >();
  private envMap: THREE.Texture | null = null;

  constructor() {
    super();
    this.loadMatcapTexture();
  }

  get currentMode(): ShadingMode {
    return this.currentModeSubject.value;
  }

  private loadMatcapTexture() {
    const loader = new THREE.TextureLoader();
    const matcapUrl = 'assets/matcaps/clay-default.png';

    loader.load(
      matcapUrl,
      (texture) => {
        this.matcapTexture = texture;
        if (this.currentMode === 'solid') {
          this.currentModeSubject.next('solid');
        }
      },
      undefined,
      (error) => {
        console.error('Failed to load matcap texture, using fallback: ', error);
        this.createFallbackMatcap();
      },
    );
  }

  private createFallbackMatcap() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    const gradient = ctx.createRadialGradient(128, 96, 0, 128, 96, 128);
    gradient.addColorStop(0, '#f5f0e1');
    gradient.addColorStop(0.5, '#d4c4a0');
    gradient.addColorStop(1, '#8b7355');

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);

    this.matcapTexture = new THREE.CanvasTexture(canvas);

    if (this.currentMode === 'solid') {
      this.currentModeSubject.next('solid');
    }
  }

  public setMode(mode: ShadingMode) {
    this.currentModeSubject.next(mode);
  }

  public applyModeToObjects(objects: THREE.Object3D[], mode?: ShadingMode) {
    const targetMode = mode || this.currentMode;

    objects.forEach((object) => {
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          this.applyModeToMesh(child, targetMode);
        }
      });
    });
  }

  private applyModeToMesh(mesh: THREE.Mesh, mode: ShadingMode) {
    if (!(mesh as any).isUserModel) return;

    if (!this.originalMaterials.has(mesh)) {
      this.originalMaterials.set(mesh, mesh.material);
    }

    const originalMaterial = this.originalMaterials.get(mesh);
    const modifiedMaterial = this.modifiedMaterials.get(mesh);

    switch (mode) {
      case 'solid':
        this.applySolidMode(mesh, originalMaterial);
        break;
      case 'wireframe':
        this.applyWireframeMode(mesh);
        break;
      case 'material':
        this.applyMaterialPreviewMode(mesh, modifiedMaterial || mesh.material);
        break;
    }
  }

  public updateModifiedMaterial(
    mesh: THREE.Mesh,
    material: THREE.Material | THREE.Material[],
  ) {
    this.modifiedMaterials.set(mesh, material);
  }

  private applySolidMode(
    mesh: THREE.Mesh,
    originalMaterial: THREE.Material | THREE.Material[] | undefined,
  ) {
    if (!originalMaterial) return;

    if (this.matcapTexture) {
      const color = this.extractMaterialColor(originalMaterial);
      const baseMaterial = Array.isArray(originalMaterial)
        ? originalMaterial[0]
        : originalMaterial;
      mesh.material = this.getMatcapMaterial(color, baseMaterial);
    } else {
      this.applyStandardSolidMode(mesh, originalMaterial);
    }
  }

  private applyStandardSolidMode(
    mesh: THREE.Mesh,
    originalMaterial: THREE.Material | THREE.Material[] | undefined,
  ) {
    if (!originalMaterial) return;

    const color = this.extractMaterialColor(originalMaterial);
    const baseMaterial = Array.isArray(originalMaterial)
      ? originalMaterial[0]
      : originalMaterial;

    const standardMaterial = new THREE.MeshStandardMaterial({
      color: color,
      metalness: 0.0,
      roughness: 0.8,
      transparent: false,
      opacity: 1.0,
      emissive: 0x000000,
      emissiveIntensity: 0,
      flatShading: false,
    });

    this.copyMaterialFlags(baseMaterial, standardMaterial);
    mesh.material = standardMaterial;
  }

  private applyWireframeMode(mesh: THREE.Mesh) {
    mesh.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
    });
  }

  private applyMaterialPreviewMode(
    mesh: THREE.Mesh,
    originalMaterial: THREE.Material | THREE.Material[] | undefined,
  ) {
    if (!originalMaterial) return;

    if (this.envMap) {
      const modifiedMaterial = this.modifiedMaterials.get(mesh);
      const sourceMaterial = modifiedMaterial || originalMaterial;

      const baseMaterial = Array.isArray(sourceMaterial)
        ? sourceMaterial[0]
        : sourceMaterial;

      const materialProps: any = {
        metalness: 0,
        roughness: 0.5,
        envMap: this.envMap,
        envMapIntensity: 1.0,
      };

      // Copy common properties that might have been modified
      if ('color' in baseMaterial) {
        materialProps.color = (baseMaterial as any).color;
      }
      if ('metalness' in baseMaterial) {
        materialProps.metalness = (baseMaterial as any).metalness;
      }
      if ('roughness' in baseMaterial) {
        materialProps.roughness = (baseMaterial as any).roughness;
      }
      if ('transparent' in baseMaterial) {
        materialProps.transparent = (baseMaterial as any).transparent;
      }
      if ('opacity' in baseMaterial) {
        materialProps.opacity = (baseMaterial as any).opacity;
      }
      if ('emissive' in baseMaterial) {
        materialProps.emissive = (baseMaterial as any).emissive;
      }
      if ('emissiveIntensity' in baseMaterial) {
        materialProps.emissiveIntensity = (
          baseMaterial as any
        ).emissiveIntensity;
      }
      if ('wireframe' in baseMaterial) {
        materialProps.wireframe = (baseMaterial as any).wireframe;
      }
      if ('flatShading' in baseMaterial) {
        materialProps.flatShading = (baseMaterial as any).flatShading;
      }

      if (baseMaterial instanceof THREE.MeshPhysicalMaterial) {
        const physicalMaterial = new THREE.MeshPhysicalMaterial(materialProps);

        physicalMaterial.clearcoat = baseMaterial.clearcoat;
        physicalMaterial.clearcoatRoughness = baseMaterial.clearcoatRoughness;
        physicalMaterial.transmission = baseMaterial.transmission;
        physicalMaterial.ior = baseMaterial.ior;

        if (baseMaterial.normalScale) {
          physicalMaterial.normalScale.copy(baseMaterial.normalScale);
        }

        this.copyMaterialFlags(baseMaterial, physicalMaterial);
        mesh.material = physicalMaterial;
      } else {
        const hdriMaterial = new THREE.MeshStandardMaterial(materialProps);

        if (
          'normalScale' in baseMaterial &&
          (baseMaterial as any).normalScale
        ) {
          hdriMaterial.normalScale.copy((baseMaterial as any).normalScale);
        }

        this.copyMaterialFlags(baseMaterial, hdriMaterial);
        mesh.material = hdriMaterial;
      }
    } else {
      const modifiedMaterial = this.modifiedMaterials.get(mesh);
      mesh.material = modifiedMaterial || originalMaterial;
    }
  }

  private getMatcapMaterial(
    color: THREE.Color,
    originalMaterial?: THREE.Material,
  ): THREE.MeshMatcapMaterial {
    const colorKey = color.getHexString();

    if (this.matcapMaterialCache.has(colorKey)) {
      const cached = this.matcapMaterialCache.get(colorKey)!;
      this.copyMaterialFlags(originalMaterial, cached);
      return cached;
    }

    const matcapMaterial = new THREE.MeshMatcapMaterial({
      matcap: this.matcapTexture,
      color: color,
      transparent: false,
      opacity: 1.0,
    });

    this.copyMaterialFlags(originalMaterial, matcapMaterial);
    this.matcapMaterialCache.set(colorKey, matcapMaterial);

    return matcapMaterial;
  }

  private copyMaterialFlags(
    source: THREE.Material | undefined,
    target: THREE.Material,
  ) {
    if (!source) return;

    if ('skinning' in source && 'skinning' in target) {
      (target as any).skinning = (source as any).skinning;
    }
    if ('morphTargets' in source && 'morphTargets' in target) {
      (target as any).morphTargets = (source as any).morphTargets;
    }
    if ('morphNormals' in source && 'morphNormals' in target) {
      (target as any).morphNormals = (source as any).morphNormals;
    }
  }

  private extractMaterialColor(
    material: THREE.Material | THREE.Material[],
  ): THREE.Color {
    if (Array.isArray(material)) {
      if (material.length > 0 && 'color' in material[0]) {
        return (material[0] as any).color.clone();
      }
    } else if ('color' in material) {
      return (material as any).color.clone();
    }
    return new THREE.Color(0xcccccc);
  }

  public setEnvironmentMap(envMap: THREE.Texture | null) {
    this.envMap = envMap;
    if (this.currentMode === 'material') {
      this.currentModeSubject.next('material');
    }
  }

  public dispose() {
    this.matcapTexture?.dispose();
    this.matcapMaterialCache.forEach((material) => material.dispose());
    this.matcapMaterialCache.clear();
    this.originalMaterials.clear();
    this.modifiedMaterials.clear();
  }

  public getModifiedMaterial(
    mesh: THREE.Mesh,
  ): THREE.Material | THREE.Material[] | null {
    return this.modifiedMaterials.get(mesh) || null;
  }

  public override ngOnDestroy() {
    this.dispose();
    super.ngOnDestroy();
  }
}
