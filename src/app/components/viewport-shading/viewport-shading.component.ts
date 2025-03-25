import { Component, OnInit, OnDestroy } from '@angular/core';
import * as THREE from 'three';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { Subscription } from 'rxjs';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';

// Define available shading modes
export type ShadingMode = 'solid' | 'wireframe' | 'material';

@Component({
  selector: 'app-viewport-shading',
  template: `
    <div class="shading-controls">
      <button
        [class.active]="currentMode === 'solid'"
        (click)="setMode('solid')"
      >
        Solid
      </button>
      <button
        [class.active]="currentMode === 'wireframe'"
        (click)="setMode('wireframe')"
      >
        Wireframe
      </button>
      <button
        [class.active]="currentMode === 'material'"
        (click)="setMode('material')"
      >
        Material Preview
      </button>
    </div>
  `,
  styles: [
    `
      .shading-controls {
        display: flex;
        gap: 8px;
        padding: 8px;
        background-color: #2a2a2a;
        border-radius: 4px;
      }

      button {
        padding: 6px 12px;
        border: none;
        background-color: #444;
        color: #ddd;
        border-radius: 3px;
        cursor: pointer;
        transition: all 0.2s;
      }

      button:hover {
        background-color: #555;
      }

      button.active {
        background-color: #0088ff;
        color: white;
      }
    `,
  ],
})
export class ViewportShadingComponent implements OnInit, OnDestroy {
  currentMode: ShadingMode = 'solid';
  private sceneReadySubscription: Subscription | null = null;
  private originalMaterials = new Map<
    THREE.Object3D,
    THREE.Material | THREE.Material[]
  >();
  private envMap: THREE.Texture | null = null;

  constructor(private sceneService: SceneFacadeService) {}

  ngOnInit() {
    // Wait for the scene to be ready before initializing
    this.sceneReadySubscription = this.sceneService.sceneReady$.subscribe(
      (ready) => {
        if (ready) {
          // Apply default solid mode
          this.setMode('solid');
        }
      },
    );

    // Load environment map for material preview
    this.loadEnvironmentMap();
  }

  ngOnDestroy() {
    if (this.sceneReadySubscription) {
      this.sceneReadySubscription.unsubscribe();
    }
  }

  setMode(mode: ShadingMode) {
    if (this.currentMode === mode) return;

    this.currentMode = mode;
    const scene = this.sceneService.scene;

    // Apply the selected shading mode to all meshes in the scene
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        this.applyModeToMesh(object, mode);
      }
    });

    // Apply lighting appropriate for the selected mode
    this.updateLighting(mode);
  }

  private applyModeToMesh(mesh: THREE.Mesh, mode: ShadingMode) {
    // Skip transform controls / gizmo elements
    if (this.isTransformControlElement(mesh)) {
      return;
    }

    // Store original material if not already stored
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

  // Check if the mesh is part of the transform controls
  private isTransformControlElement(object: THREE.Object3D): boolean {
    // Check if the object is part of transform controls by traversing up the parent chain
    let parent = object.parent;
    while (parent) {
      // Check if any parent in the chain is a TransformControls instance or the helper gizmo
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

    // Also check object's own properties
    return (
      (object.userData && object.userData['isTransformControlsGizmo']) ||
      object.type === 'TransformControlsGizmo' ||
      object.name === 'transformControls' ||
      object.name.includes('gizmo')
    );
  }

  private applySolidMode(
    mesh: THREE.Mesh,
    originalMaterial: THREE.Material | THREE.Material[] | undefined,
  ) {
    if (!originalMaterial) return;

    // Create a simple flat shaded material that preserves the original color
    let color = new THREE.Color(0xaaaaaa);

    // Try to extract color from original material
    if (Array.isArray(originalMaterial)) {
      // For multi-materials, use the first material's color
      if (originalMaterial.length > 0 && 'color' in originalMaterial[0]) {
        color = (originalMaterial[0] as THREE.MeshStandardMaterial).color;
      }
    } else if ('color' in originalMaterial) {
      color = (originalMaterial as THREE.MeshStandardMaterial).color;
    }

    mesh.material = new THREE.MeshStandardMaterial({
      color: color,
      flatShading: true,
      wireframe: false,
      metalness: 0.1,
      roughness: 0.8,
    });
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

    // Restore original material for material preview
    mesh.material = originalMaterial;

    // Apply environment map to PBR materials
    if (this.envMap) {
      if (Array.isArray(originalMaterial)) {
        originalMaterial.forEach((mat) => this.applyEnvMapToMaterial(mat));
      } else {
        this.applyEnvMapToMaterial(originalMaterial);
      }
    }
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

  private updateLighting(mode: ShadingMode) {
    const scene = this.sceneService.scene;

    // Remove existing lights
    scene.children = scene.children.filter(
      (obj) => !(obj instanceof THREE.Light),
    );

    if (mode === 'material') {
      // Studio lighting setup for material preview
      const ambientLight = new THREE.AmbientLight(0xffffff, 0.3);
      scene.add(ambientLight);

      // Key light
      const keyLight = new THREE.DirectionalLight(0xffffff, 0.8);
      keyLight.position.set(5, 5, 5);
      keyLight.castShadow = true;
      keyLight.shadow.bias = -0.0001;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      scene.add(keyLight);

      // Fill light
      const fillLight = new THREE.DirectionalLight(0xffffff, 0.4);
      fillLight.position.set(-5, 5, -5);
      scene.add(fillLight);

      // Rim light
      const rimLight = new THREE.DirectionalLight(0xffffff, 0.3);
      rimLight.position.set(0, -10, 0);
      scene.add(rimLight);
    } else {
      // Basic lighting for solid and wireframe modes
      const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
      scene.add(ambientLight);

      const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
      dirLight.position.set(5, 5, 5);
      dirLight.castShadow = true;
      scene.add(dirLight);
    }
  }

  private loadEnvironmentMap() {
    // Create a texture loader
    const textureLoader = new THREE.TextureLoader();

    // Load an HDR-like environment map
    // You'll need to add this to your assets folder
    textureLoader.load(
      'assets/environment/studio_small.jpg', // Path to environment map
      (texture) => {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        this.envMap = texture;

        // If current mode is material preview, update all materials
        if (this.currentMode === 'material') {
          const scene = this.sceneService.scene;
          scene.traverse((object) => {
            if (
              object instanceof THREE.Mesh &&
              !this.isTransformControlElement(object)
            ) {
              const material = object.material;
              if (Array.isArray(material)) {
                material.forEach((mat) => this.applyEnvMapToMaterial(mat));
              } else {
                this.applyEnvMapToMaterial(material);
              }
            }
          });
        }
      },
      undefined,
      (error) => {
        console.error('Error loading environment map:', error);
      },
    );
  }
}
