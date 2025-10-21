import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';
import { BaseThreeService } from '@services/core/base-three.service';

export type ShadingMode = 'solid' | 'wireframe' | 'material' | 'rendered';

@Injectable({
  providedIn: 'root',
})
export class ViewportShadingService extends BaseThreeService {
  private currentModeSubject = new BehaviorSubject<ShadingMode>('material');
  public currentMode$ = this.currentModeSubject.asObservable();

  private originalMaterials = new Map<
    THREE.Object3D,
    THREE.Material | THREE.Material[]
  >();
  private matcapTexture: THREE.Texture | null = null;
  private matcapMaterialCache = new Map<string, THREE.MeshMatcapMaterial>();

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

        (this.matcapTexture.userData ||= {})['__viewport'] = true;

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
    if (!mesh.userData['isUserAsset']) return;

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
        break;
    }
  }

  private applySolidMode(
    mesh: THREE.Mesh,
    originalMaterial: THREE.Material | THREE.Material[] | undefined,
  ) {
    if (!originalMaterial) return;

    if (this.matcapTexture) {
      const color = new THREE.Color(0xffffff);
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

    const standardMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.0,
      roughness: 0.8,
      transparent: false,
      opacity: 1.0,
      emissive: 0x000000,
      emissiveIntensity: 0,
      flatShading: false,
    });

    mesh.material = standardMaterial;
  }

  private applyWireframeMode(mesh: THREE.Mesh) {
    mesh.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
    });
  }

  private getMatcapMaterial(
    color: THREE.Color,
    originalMaterial?: THREE.Material,
  ): THREE.MeshMatcapMaterial {
    const colorKey = color.getHexString();

    if (this.matcapMaterialCache.has(colorKey)) {
      const cached = this.matcapMaterialCache.get(colorKey)!;
      return cached;
    }

    const matcapMaterial = new THREE.MeshMatcapMaterial({
      matcap: this.matcapTexture,
      color: color,
      transparent: false,
      opacity: 1.0,
      side: THREE.DoubleSide,
    });

    matcapMaterial.flatShading = true;

    (matcapMaterial.userData ||= {})['__viewport'] = true;

    this.matcapMaterialCache.set(colorKey, matcapMaterial);

    return matcapMaterial;
  }

  public dispose() {
    this.matcapTexture?.dispose();
    this.matcapMaterialCache.forEach((material) => material.dispose());
    this.matcapMaterialCache.clear();
    this.originalMaterials.clear();
  }

  public override ngOnDestroy() {
    this.dispose();
    super.ngOnDestroy();
  }
}
