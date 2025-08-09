import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import * as THREE from 'three';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private outlineRenderTarget!: THREE.WebGLRenderTarget;
  private maskRenderTarget!: THREE.WebGLRenderTarget;
  private selectedObjects: THREE.Object3D[] = [];
  private outlineMaterial!: THREE.MeshBasicMaterial;
  private compositeMaterial!: THREE.ShaderMaterial;
  private http = inject(HttpClient);

  // Cache shaders after first load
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

    // Load shaders
    const [vertexShader, fragmentShader] = await Promise.all([
      this.loadShader('outline/vertex.glsl'),
      this.loadShader('outline/fragment.glsl'),
    ]);

    // Create render targets
    this.outlineRenderTarget = new THREE.WebGLRenderTarget(width, height, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    this.maskRenderTarget = new THREE.WebGLRenderTarget(width, height, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    // Create white material for mask rendering
    this.outlineMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });

    // Create composite material for final rendering
    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tMask: { value: null },
        resolution: { value: new THREE.Vector2(width, height) },
        outlineColor: { value: new THREE.Color(0xa100ff) }, // Purple outline
        outlineThickness: { value: 1.5 },
      },
      vertexShader,
      fragmentShader,
      transparent: false,
      depthTest: false,
      depthWrite: false,
    });
  }

  setSelectedObjects(objects: THREE.Object3D[]) {
    this.selectedObjects = objects;
  }

  render() {
    if (!this.renderer || !this.scene || !this.camera) return;

    // If no objects are selected, just render normally
    if (this.selectedObjects.length === 0) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // Store original state
    const originalRenderTarget = this.renderer.getRenderTarget();
    const originalAutoClear = this.renderer.autoClear;
    const originalClearColor = this.renderer.getClearColor(new THREE.Color());
    const originalClearAlpha = this.renderer.getClearAlpha();

    // First pass: render scene normally to outline render target
    this.renderer.setRenderTarget(this.outlineRenderTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    // Second pass: render mask of selected objects
    this.renderer.setRenderTarget(this.maskRenderTarget);
    this.renderer.setClearColor(0x000000, 0); // Clear to black
    this.renderer.clear();

    // Store original materials and visibility
    const originalMaterials = new Map<
      THREE.Mesh,
      THREE.Material | THREE.Material[]
    >();
    const originalVisibility = new Map<THREE.Object3D, boolean>();

    // Hide all objects first
    this.scene.traverse((child) => {
      if (child !== this.scene) {
        originalVisibility.set(child, child.visible);
        child.visible = false;
      }
    });

    // Show and apply white material to selected objects and their children
    this.selectedObjects.forEach((obj) => {
      // First, make sure the object's parent hierarchy is visible
      this.makeParentHierarchyVisible(obj, originalVisibility);
      // Then make the object and its children visible with outline material
      this.makeObjectAndChildrenVisible(obj, originalMaterials);
    });

    // Render the mask
    this.renderer.render(this.scene, this.camera);

    // Restore materials and visibility
    originalMaterials.forEach((material, mesh) => {
      mesh.material = material;
    });

    originalVisibility.forEach((visible, object) => {
      object.visible = visible;
    });

    // Final pass: composite the outline
    this.renderer.setRenderTarget(originalRenderTarget);
    this.renderer.setClearColor(originalClearColor, originalClearAlpha);
    this.renderer.autoClear = originalAutoClear;

    // Update uniforms
    this.compositeMaterial.uniforms['tDiffuse'].value =
      this.outlineRenderTarget.texture;
    this.compositeMaterial.uniforms['tMask'].value =
      this.maskRenderTarget.texture;

    // Create fullscreen quad for compositing
    const quadGeometry = new THREE.PlaneGeometry(2, 2);
    const quadMesh = new THREE.Mesh(quadGeometry, this.compositeMaterial);

    // Create orthographic scene for fullscreen quad
    const orthoScene = new THREE.Scene();
    orthoScene.add(quadMesh);

    const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // **FIX: Preserve depth testing state**
    const gl = this.renderer.getContext();
    const depthTestEnabled = gl.isEnabled(gl.DEPTH_TEST);

    this.renderer.autoClear = false;
    this.renderer.clear();

    // Disable depth testing for composite pass
    this.renderer.render(orthoScene, orthoCamera);

    // **FIX: Restore original depth test state**
    if (depthTestEnabled) {
      gl.enable(gl.DEPTH_TEST);
    } else {
      gl.disable(gl.DEPTH_TEST);
    }

    // Cleanup
    quadGeometry.dispose();
    orthoScene.remove(quadMesh);
  }

  /**
   * Make parent hierarchy visible (but don't apply outline material to parents)
   */
  private makeParentHierarchyVisible(
    obj: THREE.Object3D,
    originalVisibility: Map<THREE.Object3D, boolean>,
  ): void {
    let current = obj.parent;
    while (current && current !== this.scene) {
      if (!originalVisibility.has(current)) {
        originalVisibility.set(current, current.visible);
      }
      current.visible = true;
      current = current.parent;
    }
  }

  /**
   * NEW METHOD: Make an object and all its children visible and apply outline material
   */
  private makeObjectAndChildrenVisible(
    obj: THREE.Object3D,
    originalMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>,
  ): void {
    obj.visible = true;

    // If it's a mesh, apply the outline material
    if (obj instanceof THREE.Mesh) {
      originalMaterials.set(obj, obj.material);
      obj.material = this.outlineMaterial;
    }

    // Recursively process all children
    obj.children.forEach((child) => {
      this.makeObjectAndChildrenVisible(child, originalMaterials);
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
    if (this.outlineRenderTarget) {
      this.outlineRenderTarget.setSize(width, height);
    }
    if (this.maskRenderTarget) {
      this.maskRenderTarget.setSize(width, height);
    }
    if (this.compositeMaterial) {
      this.compositeMaterial.uniforms['resolution'].value.set(width, height);
    }
  }

  dispose() {
    if (this.outlineRenderTarget) {
      this.outlineRenderTarget.dispose();
    }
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
