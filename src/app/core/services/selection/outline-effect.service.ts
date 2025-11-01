import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import * as THREE from 'three';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { ShaderLoaderService } from '@services/core/shader-loader.service';
import { Mode } from '@core/mode/models/mode.model';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
  private maskRenderTarget!: THREE.WebGLRenderTarget;
  private selectedObjects: THREE.Object3D[] = [];
  private outlineMaterial!: THREE.MeshBasicMaterial;
  private compositeMaterial!: THREE.ShaderMaterial;
  private http = inject(HttpClient);

  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly shaderLoaderService = inject(ShaderLoaderService);
  private readonly modeManagerService = inject(ModeManagerService);

  async init(width: number, height: number) {
    const [vertexShader, fragmentShader] = await Promise.all([
      this.shaderLoaderService.load('outline/vertex.glsl'),
      this.shaderLoaderService.load('outline/fragment.glsl'),
    ]);

    this.maskRenderTarget = new THREE.WebGLRenderTarget(width, height, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    this.outlineMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });

    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tMask: { value: this.maskRenderTarget.texture },
        resolution: { value: new THREE.Vector2(width, height) },
        outlineColor: { value: new THREE.Color(0xa100ff) },
        outlineThickness: { value: 1.5 },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
  }

  setSelectedObjects(objects: THREE.Object3D[]) {
    this.selectedObjects = objects;
  }

  render() {
    if (
      !this.sceneCoreService.renderer ||
      !this.sceneCoreService.scene ||
      !this.sceneCoreService.camera ||
      this.modeManagerService.isMode(Mode.EDIT)
    )
      return;

    this.sceneCoreService.render();

    if (this.selectedObjects.length === 0) {
      return;
    }

    const originalRenderTarget =
      this.sceneCoreService.renderer.getRenderTarget();
    const originalAutoClear = this.sceneCoreService.renderer.autoClear;
    const originalClearColor = this.sceneCoreService.renderer.getClearColor(
      new THREE.Color(),
    );
    const originalClearAlpha = this.sceneCoreService.renderer.getClearAlpha();
    const originalOverrideMaterial =
      this.sceneCoreService.scene.overrideMaterial;

    this.renderMaskWithLayers();

    this.sceneCoreService.scene.overrideMaterial = originalOverrideMaterial;
    this.sceneCoreService.renderer.setRenderTarget(originalRenderTarget);
    this.sceneCoreService.renderer.setClearColor(
      originalClearColor,
      originalClearAlpha,
    );

    const quadGeometry = new THREE.PlaneGeometry(2, 2);
    const quadMesh = new THREE.Mesh(quadGeometry, this.compositeMaterial);

    const orthoScene = new THREE.Scene();
    orthoScene.add(quadMesh);

    const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.sceneCoreService.renderer.autoClear = false;
    this.sceneCoreService.render(orthoScene, orthoCamera);

    this.sceneCoreService.renderer.autoClear = originalAutoClear;

    quadGeometry.dispose();
    orthoScene.remove(quadMesh);
  }

  private renderMaskWithLayers(): void {
    const originalCameraLayers = this.sceneCoreService.camera.layers.mask;
    const originalSceneOverride = this.sceneCoreService.scene.overrideMaterial;
    const originalObjectLayers = new Map<THREE.Object3D, number>();
    const originalEnvironment = this.sceneCoreService.scene.environment;
    const originalBackground = this.sceneCoreService.scene.background;

    // Temporarily disable environment and background for mask rendering
    this.sceneCoreService.scene.environment = null;
    this.sceneCoreService.scene.background = null;

    this.selectedObjects.forEach((obj) => {
      this.setObjectAndChildrenToLayer(obj, 1, originalObjectLayers);
    });

    this.sceneCoreService.camera.layers.set(1);

    this.outlineMaterial.userData['__viewport'] = true;
    this.sceneCoreService.scene.overrideMaterial = this.outlineMaterial;
    this.sceneCoreService.renderer.setRenderTarget(this.maskRenderTarget);
    this.sceneCoreService.renderer.setClearColor(0x000000, 0);
    this.sceneCoreService.renderer.clear();
    this.sceneCoreService.render();

    this.sceneCoreService.scene.overrideMaterial = originalSceneOverride;
    this.sceneCoreService.scene.environment = originalEnvironment;
    this.sceneCoreService.scene.background = originalBackground;
    this.sceneCoreService.camera.layers.mask = originalCameraLayers;

    originalObjectLayers.forEach((layerMask, object) => {
      object.layers.mask = layerMask;
    });
  }

  private setObjectAndChildrenToLayer(
    obj: THREE.Object3D,
    layer: number,
    originalLayers: Map<THREE.Object3D, number>,
  ): void {
    originalLayers.set(obj, obj.layers.mask);
    obj.layers.set(layer);
    obj.children.forEach((child) => {
      this.setObjectAndChildrenToLayer(child, layer, originalLayers);
    });
  }

  setOutlineColor(color: string | number) {
    if (this.compositeMaterial) {
      this.compositeMaterial.uniforms['outlineColor'].value.set(color);
    }
  }

  setOutlineThickness(thickness: number) {
    if (this.compositeMaterial) {
      this.compositeMaterial.uniforms['outlineThickness'].value = thickness;
    }
  }

  onWindowResize(width: number, height: number) {
    if (this.maskRenderTarget) {
      this.maskRenderTarget.setSize(width, height);
    }
    if (this.compositeMaterial) {
      this.compositeMaterial.uniforms['resolution'].value.set(width, height);
    }
  }

  dispose() {
    if (this.maskRenderTarget) {
      this.maskRenderTarget.dispose();
    }
    if (this.outlineMaterial) {
      this.outlineMaterial.dispose();
    }
    if (this.compositeMaterial) {
      this.compositeMaterial.dispose();
    }
  }
}
