import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';

export type ShadingMode = 'solid' | 'wireframe' | 'material' | 'rendered';

@Injectable({
  providedIn: 'root',
})
export class ViewportShadingService {
  private currentModeSubject = new BehaviorSubject<ShadingMode>('solid');
  public currentMode$ = this.currentModeSubject.asObservable();

  private originalMaterials = new Map<
    THREE.Object3D,
    THREE.Material | THREE.Material[]
  >();
  private matcapTexture: THREE.Texture | null = null;
  private matcapMaterialCache = new Map<string, THREE.MeshMatcapMaterial>();
  private envMap: THREE.Texture | null = null;

  constructor() {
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

        (this.matcapTexture.userData ||= {})['__viewport'] = true;

        if (this.currentMode === 'solid') {
          this.currentModeSubject.next('solid'); // Trigger refresh
        }
      },
      undefined,
      (error) => {
        console.warn('Failed to load matcap texture, using fallback');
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

    (this.matcapTexture.userData ||= {})['__viewport'] = true;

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
    if (this.isTransformControlElement(mesh) || this.isSceneHelper(mesh)) {
      return;
    }

    if (!this.originalMaterials.has(mesh)) {
      this.originalMaterials.set(mesh, mesh.material);
    }

    const originalMaterial = this.originalMaterials.get(mesh);

    switch (mode) {
      case 'solid':
        this.applySolidMode(mesh, originalMaterial);
        break;
      case 'wireframe':
        this.applyWireframeMode(mesh);
        break;
      case 'material':
        this.applyMaterialPreviewMode(mesh, originalMaterial);
        break;
    }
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

    mesh.material = originalMaterial;

    if (this.envMap) {
      if (Array.isArray(originalMaterial)) {
        originalMaterial.forEach((mat) => this.applyEnvMapToMaterial(mat));
      } else {
        this.applyEnvMapToMaterial(originalMaterial);
      }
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

    (matcapMaterial.userData ||= {})['__viewport'] = true;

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

  private applyEnvMapToMaterial(material: THREE.Material) {
    if (
      material instanceof THREE.MeshStandardMaterial ||
      material instanceof THREE.MeshPhysicalMaterial
    ) {
      material.envMap = this.envMap;
      material.envMapIntensity = 1.0;
      material.needsUpdate = true;
    }
  }

  private isSceneHelper(object: THREE.Object3D): boolean {
    return (
      !object.userData['isUserAsset'] &&
      !(object instanceof THREE.Light) &&
      !(object instanceof THREE.Camera)
    );
  }

  private isTransformControlElement(object: THREE.Object3D): boolean {
    let parent = object.parent;
    while (parent) {
      if (
        parent instanceof TransformControls ||
        (parent.userData && parent.userData['isTransformControlsGizmo']) ||
        parent.type === 'TransformControlsGizmo' ||
        parent.name === 'transformControls' ||
        parent.name.includes('gizmo')
      ) {
        return true;
      }
      parent = parent.parent;
    }

    return (
      (object.userData && object.userData['isTransformControlsGizmo']) ||
      object.type === 'TransformControlsGizmo' ||
      object.name === 'transformControls' ||
      object.name.includes('gizmo')
    );
  }

  public dispose() {
    this.matcapTexture?.dispose();
    this.matcapMaterialCache.forEach((material) => material.dispose());
    this.matcapMaterialCache.clear();
    this.originalMaterials.clear();
  }
}
