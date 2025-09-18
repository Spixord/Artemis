import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';
import { BaseThreeService } from '@services/base-three.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';

export type ShadingMode = 'solid' | 'wireframe' | 'material' | 'rendered';

@Injectable({
  providedIn: 'root',
})
export class ViewportShadingService extends BaseThreeService {
  private currentModeSubject = new BehaviorSubject<ShadingMode>('solid');
  public currentMode$ = this.currentModeSubject.asObservable();
  private matcapTexture: THREE.Texture | null = null;
  private matcapMaterialCache = new Map<string, THREE.MeshMatcapMaterial>();

  private readonly materialXShaderService = inject(MaterialXShaderService);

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
          this.applyModeToMesh(child, targetMode, object.name);
        }
      });
    });
  }

  private applyModeToMesh(
    mesh: THREE.Mesh,
    mode: ShadingMode,
    groupName: string,
  ) {
    if (!(mesh as any).isUserModel) return;

    switch (mode) {
      case 'solid':
        this.applySolidMode(mesh, mesh.material);
        break;
      case 'wireframe':
        this.applyWireframeMode(mesh);
        break;
      case 'material':
        this.applyMaterialMode(mesh, groupName);
        break;
    }
  }

  private applyMaterialMode(
    child: THREE.Mesh,
    groupName: string,
    materialName: string = 'M_Default',
  ): void {
    if (child.userData['MaterialX']) {
      child.material = child.userData['MaterialX'];
      return;
    }

    const geomPath = `/geo/${groupName}/*`;
    const assignName = `${groupName}`;

    this.materialXShaderService.setAssignMaterial(
      assignName,
      geomPath,
      materialName,
    );

    const elem = this.materialXShaderService.getMaterialElement(assignName);
    const rawShaderMaterial =
      this.materialXShaderService.generateShaderMaterial(elem);

    if (rawShaderMaterial) {
      // Dispose old material if it exists
      if (child.material && child.material !== rawShaderMaterial) {
        if (Array.isArray(child.material)) {
          child.material.forEach((mat) => mat.dispose());
        } else {
          child.material.dispose();
        }
      }

      // Apply new material and force update
      child.material = rawShaderMaterial.clone();
      child.material.needsUpdate = true;

      // Ensure geometry attributes are properly set
      if (child.geometry) {
        child.geometry.computeBoundingBox();
        child.geometry.computeBoundingSphere();
        if (!child.geometry.attributes['normal']) {
          child.geometry.computeVertexNormals();
        }
      }

      child.userData['MaterialX'] = child.material;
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
      mesh.material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
      });
    }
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
    });

    this.matcapMaterialCache.set(colorKey, matcapMaterial);

    return matcapMaterial;
  }

  public dispose() {
    this.matcapTexture?.dispose();
    this.matcapMaterialCache.forEach((material) => material.dispose());
    this.matcapMaterialCache.clear();
  }

  public override ngOnDestroy() {
    this.dispose();
    super.ngOnDestroy();
  }
}
