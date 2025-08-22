import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import * as THREE from 'three';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private maskRenderTarget!: THREE.WebGLRenderTarget;
  private selectedObjects: THREE.Object3D[] = [];
  private outlineMaterial!: THREE.MeshBasicMaterial;
  private compositeMaterial!: THREE.ShaderMaterial;
  private http = inject(HttpClient);

  private shaderCache = new Map<string, string>();

  private async loadShader(path: string): Promise<string> {
    if (this.shaderCache.has(path)) {
      return this.shaderCache.get(path)!;
    }

    try {
      const shaderUrl = `./assets/shaders/${path}`;
      const shader = await firstValueFrom(
        this.http.get(shaderUrl, {
          responseType: 'text',
        }),
      );

      this.shaderCache.set(path, shader);
      return shader;
    } catch (error) {
      console.error(`Failed to load shader: ${path}`, error);
      throw error;
    }
  }

  async init(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const [vertexShader, fragmentShader] = await Promise.all([
      this.loadShader('outline/vertex.glsl'),
      this.loadShader('outline/fragment.glsl'),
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
    if (!this.renderer || !this.scene || !this.camera) return;

    this.renderer.render(this.scene, this.camera);

    if (this.selectedObjects.length === 0) {
      return;
    }

    const originalRenderTarget = this.renderer.getRenderTarget();
    const originalAutoClear = this.renderer.autoClear;
    const originalClearColor = this.renderer.getClearColor(new THREE.Color());
    const originalClearAlpha = this.renderer.getClearAlpha();
    const originalOverrideMaterial = this.scene.overrideMaterial;

    this.renderMaskWithLayers();

    this.scene.overrideMaterial = originalOverrideMaterial;
    this.renderer.setRenderTarget(originalRenderTarget);
    this.renderer.setClearColor(originalClearColor, originalClearAlpha);

    const quadGeometry = new THREE.PlaneGeometry(2, 2);
    const quadMesh = new THREE.Mesh(quadGeometry, this.compositeMaterial);

    const orthoScene = new THREE.Scene();
    orthoScene.add(quadMesh);

    const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.renderer.autoClear = false;
    this.renderer.render(orthoScene, orthoCamera);

    this.renderer.autoClear = originalAutoClear;

    quadGeometry.dispose();
    orthoScene.remove(quadMesh);
  }

  private renderMaskWithLayers(): void {
    const originalCameraLayers = this.camera.layers.mask;
    const originalSceneOverride = this.scene.overrideMaterial;
    const originalObjectLayers = new Map<THREE.Object3D, number>();
    const originalEnvironment = this.scene.environment;
    const originalBackground = this.scene.background;

    // Temporarily disable environment and background for mask rendering
    this.scene.environment = null;
    this.scene.background = null;

    this.selectedObjects.forEach((obj) => {
      this.setObjectAndChildrenToLayer(obj, 1, originalObjectLayers);
    });

    this.camera.layers.set(1);

    this.scene.overrideMaterial = this.outlineMaterial;
    this.renderer.setRenderTarget(this.maskRenderTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    this.scene.overrideMaterial = originalSceneOverride;
    this.scene.environment = originalEnvironment;
    this.scene.background = originalBackground;
    this.camera.layers.mask = originalCameraLayers;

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
