import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';
import { BaseThreeService } from '@services/core/base-three.service';
import { RenderControlService } from '@services/render-control.service';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { VectorAttribute } from '@interfaces/sceneNode';

export type ShadingMode = 'solid' | 'wireframe' | 'material' | 'rendered';

@Injectable({
  providedIn: 'root',
})
export class ViewportShadingService extends BaseThreeService {
  private currentModeSubject = new BehaviorSubject<ShadingMode>('solid');
  public currentMode$ = this.currentModeSubject.asObservable();
  private matcapTexture: THREE.Texture | null = null;
  private matcapMaterialCache = new Map<string, THREE.MeshMatcapMaterial>();
  private readonly renderControl = inject(RenderControlService);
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
    this.renderControl.pause();
    objects.forEach((object) => {
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          this.applyModeToMesh(child, targetMode, object.name);
        }
      });
    });
    this.renderControl.resume();
  }

  private applyModeToMesh(mesh: THREE.Mesh, mode: ShadingMode, groupName: string) {
    if (!mesh.userData['isUserAsset']) return;

    switch (mode) {
      case 'solid':
        this.applySolidMode(mesh);
        break;
      case 'wireframe':
        this.applyWireframeMode(mesh);
        break;
      case 'material':
        this.applyMaterialMode(mesh, groupName);
        break;
    }
  }

  private applyMaterialMode(child: THREE.Mesh, groupName: string): void {
    if (child.userData['MaterialX']) {
      child.material = child.userData['MaterialX'].clone() as THREE.RawShaderMaterial;
      child.material.needsUpdate = true;
      return;
    }

    this.materialXShaderService.buildMaterialForMesh(child, groupName);
  }

  private applySolidMode(mesh: THREE.Mesh) {
    if (this.matcapTexture) {
      const color = new THREE.Color(0xffffff);
      mesh.material = this.getMatcapMaterial(color);
    } else {
      mesh.material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
      });
    }
  }

  private applyWireframeMode(mesh: THREE.Mesh) {
    mesh.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
    });
  }

  private getMatcapMaterial(color: THREE.Color): THREE.MeshMatcapMaterial {
    const colorKey = color.getHexString();

    if (this.matcapMaterialCache.has(colorKey)) {
      const cached = this.matcapMaterialCache.get(colorKey)!;
      return cached;
    }

    const matcapMaterial = new THREE.MeshMatcapMaterial({
      matcap: this.matcapTexture,
      color: color,
      side: THREE.DoubleSide,
      transparent: false,
      opacity: 1.0,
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
  }

  public override ngOnDestroy() {
    this.dispose();
    super.ngOnDestroy();
  }
}
