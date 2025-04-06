import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { LineSegments } from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { TransformMode } from '../components/tool-shelf/tool-shelf.component';
import { debounceTime, Subject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class ObjectSelectionService {
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectedObject: THREE.Object3D | null = null;
  private originalMaterials = new Map();
  private transformControls!: TransformControls;

  private originalPosition: THREE.Vector3 = new THREE.Vector3();
  private originalRotation: THREE.Euler = new THREE.Euler();
  private originalScale: THREE.Vector3 = new THREE.Vector3(1, 1, 1);

  public objectSelected = new EventEmitter<THREE.Object3D | null>();

  private draggingChangedSubject = new Subject<boolean>();
  private isDragging = false;
  private lockSelection = false;

  private sceneCoreService = inject(SceneCoreService);
  private cameraControlsService = inject(CameraControlsService);

  public initialize(): void {
    this.transformControls = new TransformControls(
      this.sceneCoreService.camera,
      this.sceneCoreService.renderer.domElement,
    );

    const helper = this.transformControls.getHelper();
    if (helper) {
      helper.traverse((child) => {
        if (child instanceof LineSegments) {
          child.visible = false;
        }
      });
      let depth = 0;
      const originalUpdateMatrixWorld = helper.updateMatrixWorld.bind(helper);
      helper.updateMatrixWorld = (force?: boolean) => {
        depth++;
        try {
          if (depth > 20) {
            return;
          }
          originalUpdateMatrixWorld(force);
        } finally {
          depth--;
        }
      };
    }

    this.draggingChangedSubject
      .pipe(debounceTime(200))
      .subscribe((dragging) => {
        if (!dragging) {
          this.lockSelection = false;
        }
      });

    this.transformControls.addEventListener('change', () => {
      this.sceneCoreService.render();
    });

    this.transformControls.addEventListener('dragging-changed', (event) => {
      const dragEvent = event as { value: boolean };
      this.isDragging = dragEvent.value;

      if (event.value) {
        this.lockSelection = true;
      }

      this.draggingChangedSubject.next(this.isDragging);

      this.cameraControlsService.controls.enabled = !event.value;
    });

    this.transformControls.setMode('translate');

    this.sceneCoreService.renderer.domElement.addEventListener(
      'click',
      (event) => this.onMouseClick(event),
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

    this.sceneCoreService.render();
  }

  /** Handle mouse click for object selection */
  private onMouseClick(event: MouseEvent): void {
    if (this.isDragging || this.lockSelection) {
      return;
    }

    const rect =
      this.sceneCoreService.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.sceneCoreService.camera);

    const intersects = this.raycaster.intersectObjects(
      this.sceneCoreService.scene.children,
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
        while (
          topObject.parent &&
          topObject.parent !== this.sceneCoreService.scene
        ) {
          topObject = topObject.parent;
        }
        this.selectObject(topObject);
      } else {
        this.clearSelection();
      }
    }
    this.objectSelected.emit(this.selectedObject);
  }

  /** Select an object and highlight it */
  public selectObject(object: THREE.Object3D): void {
    if (this.selectedObject === object) return;

    this.selectedObject = object;

    this.originalPosition.copy(object.position);
    this.originalRotation.copy(object.rotation);
    this.originalScale.copy(object.scale);

    this.updateTransformControls();
    this.sceneCoreService.render();
  }

  /** Clear the current selection */
  public clearSelection(): void {
    if (this.selectedObject) {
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
    this.sceneCoreService.render();
  }

  /** Update transform controls to attach to selected object */
  private updateTransformControls(): void {
    if (this.selectedObject) {
      this.transformControls.attach(this.selectedObject);

      const helper = this.transformControls.getHelper();
      if (!this.sceneCoreService.scene.children.includes(helper)) {
        this.sceneCoreService.scene.add(helper);
      }
    } else {
      this.transformControls.detach();
      const helper = this.transformControls.getHelper();
      this.sceneCoreService.scene.remove(helper);
    }

    this.sceneCoreService.render();
  }

  /** Get the currently selected object */
  public getSelectedObject(): THREE.Object3D | null {
    return this.selectedObject;
  }
}
