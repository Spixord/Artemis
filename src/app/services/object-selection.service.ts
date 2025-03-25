import { EventEmitter, Injectable } from '@angular/core';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { TransformMode } from '../components/tool-shelf/tool-shelf.component';

@Injectable({
  providedIn: 'root',
})
export class ObjectSelectionService {
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectedObject: THREE.Object3D | null = null;
  private originalMaterials = new Map(); // Store original materials
  private transformControls!: TransformControls;

  // Store original transforms when object is selected
  private originalPosition: THREE.Vector3 = new THREE.Vector3();
  private originalRotation: THREE.Euler = new THREE.Euler();
  private originalScale: THREE.Vector3 = new THREE.Vector3(1, 1, 1);

  // Event emitter for object selection
  public objectSelected = new EventEmitter<THREE.Object3D | null>();

  constructor(
    private sceneCore: SceneCoreService,
    private cameraControls: CameraControlsService,
  ) {}

  public initialize(): void {
    // Initialize transform controls
    this.transformControls = new TransformControls(
      this.sceneCore.camera,
      this.sceneCore.renderer.domElement,
    );

    this.transformControls.addEventListener('change', () => {
      this.sceneCore.render();
    });

    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.cameraControls.controls.enabled = !event.value;
    });

    // Set default mode
    this.transformControls.setMode('translate');

    // Add click listener for object selection
    this.sceneCore.renderer.domElement.addEventListener('click', (event) =>
      this.onMouseClick(event),
    );
  }
  /** Set the transform control mode */
  public setTransformMode(mode: TransformMode): void {
    if (this.transformControls) {
      this.transformControls.setMode(mode);
    }
  }

  /** Reset the current transform based on mode */
  public resetTransform(mode: TransformMode): void {
    if (!this.selectedObject) return;

    switch (mode) {
      case 'translate':
        this.selectedObject.position.copy(this.originalPosition);
        break;
      case 'rotate':
        this.selectedObject.rotation.copy(this.originalRotation);
        break;
      case 'scale':
        this.selectedObject.scale.copy(this.originalScale);
        break;
    }

    this.sceneCore.render();
  }

  /** Handle mouse click for object selection */
  private onMouseClick(event: MouseEvent): void {
    const rect = this.sceneCore.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.sceneCore.camera);

    const intersects = this.raycaster.intersectObjects(
      this.sceneCore.scene.children,
      true,
    );
    this.clearSelection();

    if (intersects.length > 0) {
      const selectedObject = intersects.find((obj) => {
        return (
          obj.object.type === 'Mesh' &&
          obj.object.parent?.name !== 'gridHelper' &&
          obj.object.parent?.name !== 'axesHelper'
        );
      });

      if (selectedObject) {
        let topObject = selectedObject.object;
        while (topObject.parent && topObject.parent !== this.sceneCore.scene) {
          topObject = topObject.parent;
        }
        this.selectObject(topObject);
      }
    }
    this.objectSelected.emit(this.selectedObject);
  }

  /** Select an object and highlight it */
  private selectObject(object: THREE.Object3D): void {
    this.selectedObject = object;

    // Store original transform values
    this.originalPosition.copy(object.position);
    this.originalRotation.copy(object.rotation);
    this.originalScale.copy(object.scale);

    // Highlight the selected object
    object.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        // Store original material if not already stored
        if (!this.originalMaterials.has(child.uuid)) {
          this.originalMaterials.set(child.uuid, child.material);

          // Create a highlighted material
          if (Array.isArray(child.material)) {
            // Handle multi-material objects
            child.material = child.material.map((mat) =>
              mat.clone().setValues({
                emissive: new THREE.Color(0x8a2be2),
                emissiveIntensity: 0.5,
              }),
            );
          } else {
            // Single material
            child.material = child.material.clone();
            child.material.emissive = new THREE.Color(0x8a2be2);
            child.material.emissiveIntensity = 0.5;
          }
        }
      }
    });

    this.updateTransformControls();
    this.sceneCore.render();
  }

  /** Clear the current selection */
  public clearSelection(): void {
    if (this.selectedObject) {
      // Restore original materials
      this.selectedObject.traverse((child) => {
        if (
          child instanceof THREE.Mesh &&
          this.originalMaterials.has(child.uuid)
        ) {
          child.material = this.originalMaterials.get(child.uuid);
          this.originalMaterials.delete(child.uuid);
        }
      });
    }

    this.selectedObject = null;
    this.updateTransformControls();
    this.sceneCore.render();
  }

  /** Update transform controls to attach to selected object */
  private updateTransformControls(): void {
    if (this.selectedObject) {
      // Attach the transform controls to the selected object
      this.transformControls.attach(this.selectedObject);

      // Add the helper to the scene if not already added
      const helper = this.transformControls.getHelper();
      if (!this.sceneCore.scene.children.includes(helper)) {
        this.sceneCore.scene.add(helper);
      }
    } else {
      this.transformControls.detach();

      // Optionally remove the helper from the scene when not in use
      const helper = this.transformControls.getHelper();
      this.sceneCore.scene.remove(helper);
    }

    this.sceneCore.render();
  }

  /** Get the currently selected object */
  public getSelectedObject(): THREE.Object3D | null {
    return this.selectedObject;
  }
}
