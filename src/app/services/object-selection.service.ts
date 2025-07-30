import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { TransformMode } from '../components/tool-shelf/tool-shelf.component';
import { BehaviorSubject, debounceTime, Subject } from 'rxjs';
import { ContextMenuService } from './context-menu.service';
import { OutlineEffectService } from './outline-effect.service';
import { ContextMenuItem } from '../components/context-menu/context-menu.component';

@Injectable({
  providedIn: 'root',
})
export class ObjectSelectionService {
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectedObject = new BehaviorSubject<THREE.Object3D | null>(null);
  private originalMaterials = new Map();
  private transformControls!: TransformControls;

  private originalPosition: THREE.Vector3 = new THREE.Vector3();
  private originalRotation: THREE.Euler = new THREE.Euler();
  private originalScale: THREE.Vector3 = new THREE.Vector3(1, 1, 1);

  public deleteRequested = new EventEmitter<THREE.Object3D>();

  private draggingChangedSubject = new Subject<boolean>();
  private isDragging = false;
  private lockSelection = false;
  private ignoreNextClick = false;
  private mouseDownPosition: { x: number; y: number } | null = null;

  private sceneCoreService = inject(SceneCoreService);
  private cameraControlsService = inject(CameraControlsService);
  private contextMenuService = inject(ContextMenuService);
  private outlineEffectService = inject(OutlineEffectService);

  public initialize(): void {
    this.transformControls = new TransformControls(
      this.sceneCoreService.camera,
      this.sceneCoreService.renderer.domElement,
    );

    // Remove gizmo extension lines to avoid clipping
    const tc: any = this.transformControls;
    const helperMap: Record<string, THREE.Object3D> = tc._gizmo.helper;
    Object.values(helperMap).forEach((group: any) => {
      if (typeof group.clear === 'function') {
        group.clear();
      } else {
        while (group.children.length) {
          group.remove(group.children[0]);
        }
      }
    });

    const helper = this.transformControls.getHelper();
    if (helper) {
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
      'mousedown',
      (event) => this.onMouseDown(event),
    );

    this.sceneCoreService.renderer.domElement.addEventListener(
      'mouseup',
      (event) => this.onMouseUp(event),
    );

    this.sceneCoreService.renderer.domElement.addEventListener(
      'click',
      (event) => this.onMouseClick(event),
    );

    this.sceneCoreService.renderer.domElement.addEventListener(
      'contextmenu',
      (e) => this.onMouseRightClick(e),
    );

    this.contextMenuService.menuClosed.subscribe(() => {
      this.clearSelection();
    });
  }

  /** Set the transform control mode */
  public setTransformMode(mode: TransformMode): void {
    if (this.transformControls) {
      this.transformControls.setMode(mode);
    }
  }

  /** Reset the current transform based on mode */
  public resetTransform(mode: TransformMode): void {
    const object = this.getSelectedObject();
    if (!object) return;

    switch (mode) {
      case 'translate':
        object.position.copy(this.originalPosition);
        break;
      case 'rotate':
        object.rotation.copy(this.originalRotation);
        break;
      case 'scale':
        object.scale.copy(this.originalScale);
        break;
    }

    this.sceneCoreService.render();
  }

  private onMouseDown(event: MouseEvent): void {
    this.mouseDownPosition = { x: event.clientX, y: event.clientY };
  }

  private onMouseUp(event: MouseEvent): void {
    if (!this.mouseDownPosition) return;

    const dx = event.clientX - this.mouseDownPosition.x;
    const dy = event.clientY - this.mouseDownPosition.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    // Consider it a drag if movement exceeds 5 pixels
    if (distance > 5) {
      this.ignoreNextClick = true;
    }

    this.mouseDownPosition = null;
  }

  private onMouseClick(event: MouseEvent): void {
    if (this.isDragging || this.lockSelection || this.ignoreNextClick) {
      this.ignoreNextClick = false;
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

    // Always clear selection first to avoid state issues
    const currentSelection = this.getSelectedObject();

    if (intersects.length > 0) {
      const selectedObject = intersects.find((obj) => {
        // Check if the intersected object or any of its ancestors is a user model
        let current: THREE.Object3D | null = obj.object;
        while (current) {
          if ((current as any).isUserModel === true) {
            return obj.object.type === 'Mesh';
          }
          current = current.parent;
        }
        return false;
      });

      if (selectedObject) {
        let objectToSelect: THREE.Object3D;

        if (event.shiftKey) {
          // Shift+click: select the individual mesh
          objectToSelect = selectedObject.object;
        } else {
          // Regular click: select the top-level model
          let topLevelModel = selectedObject.object;
          while (
            topLevelModel.parent &&
            topLevelModel.parent !== this.sceneCoreService.scene
          ) {
            // If parent is also a user model, keep going up
            if ((topLevelModel.parent as any).isUserModel === true) {
              topLevelModel = topLevelModel.parent;
            } else {
              break;
            }
          }
          objectToSelect = topLevelModel;
        }

        // Only select if it's different from current selection
        if (currentSelection !== objectToSelect) {
          this.clearSelection();
          this.selectObject(objectToSelect);

          // Set the outline effect for the selected object
          this.outlineEffectService.setSelectedObjects([objectToSelect]);
        }
      } else {
        // No valid object found, clear selection
        if (currentSelection) {
          this.clearSelection();
        }
      }
    } else {
      // No intersections, clear selection if there is one
      if (currentSelection) {
        this.clearSelection();
      }
    }
  }

  private onMouseRightClick(event: MouseEvent): void {
    event.preventDefault();

    this.contextMenuService.close();

    const rect =
      this.sceneCoreService.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.sceneCoreService.camera);

    const hits = this.raycaster.intersectObjects(
      this.sceneCoreService.scene.children,
      true,
    );

    const pick = hits.find((i) => {
      // Check if the intersected object or any of its ancestors is a user model
      let current: THREE.Object3D | null = i.object;
      while (current) {
        if ((current as any).isUserModel === true) {
          return i.object.type === 'Mesh';
        }
        current = current.parent;
      }
      return false;
    });

    if (!pick) {
      return;
    }

    let objectToSelect: THREE.Object3D;

    if (event.shiftKey) {
      // Shift+right-click: select the individual mesh
      objectToSelect = pick.object;
    } else {
      // Regular right-click: select the top-level model
      let topLevelModel = pick.object as THREE.Object3D;
      while (
        topLevelModel.parent &&
        topLevelModel.parent !== this.sceneCoreService.scene
      ) {
        if ((topLevelModel.parent as any).isUserModel === true) {
          topLevelModel = topLevelModel.parent;
        } else {
          break;
        }
      }
      objectToSelect = topLevelModel;
    }

    this.outlineEffectService.setSelectedObjects([objectToSelect]);

    const items: ContextMenuItem[] = [
      {
        label: 'Delete',
        action: () => {
          if (event.shiftKey) {
            // Shift+right-click: delete individual mesh
            this.deleteIndividualMesh(objectToSelect);
          } else {
            // Regular right-click: delete entire model
            this.deleteRequested.emit(objectToSelect);
          }
          this.contextMenuService.close();
        },
      },
    ];

    this.contextMenuService.openContextMenu(event, items);
  }

  /** Delete an individual mesh from its parent */
  private deleteIndividualMesh(mesh: THREE.Object3D): void {
    if (mesh.parent) {
      // Clear selection if this mesh is currently selected
      if (this.getSelectedObject() === mesh) {
        this.clearSelection();
      }

      // Remove the mesh from its parent
      mesh.parent.remove(mesh);

      // Dispose of the mesh geometry and material to free memory
      if (mesh instanceof THREE.Mesh) {
        if (mesh.geometry) {
          mesh.geometry.dispose();
        }

        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((material) => {
            if (material.map) material.map.dispose();
            if (material.normalMap) material.normalMap.dispose();
            if (material.roughnessMap) material.roughnessMap.dispose();
            if (material.metalnessMap) material.metalnessMap.dispose();
            material.dispose();
          });
        } else {
          if (mesh.material.map) mesh.material.map.dispose();
          if (mesh.material.normalMap) mesh.material.normalMap.dispose();
          if (mesh.material.roughnessMap) mesh.material.roughnessMap.dispose();
          if (mesh.material.metalnessMap) mesh.material.metalnessMap.dispose();
          mesh.material.dispose();
        }
      }

      // Trigger a re-render
      this.sceneCoreService.render();
    }
  }

  /** Update transform controls to attach to selected object */
  private updateTransformControls(): void {
    const selectedObject = this.selectedObject.value;

    if (selectedObject) {
      this.transformControls.attach(selectedObject);

      const helper = this.transformControls.getHelper();
      if (helper && !this.sceneCoreService.scene.children.includes(helper)) {
        this.sceneCoreService.scene.add(helper);
      }
    } else {
      // Safely detach transform controls
      try {
        this.transformControls.detach();
      } catch (error) {
        console.warn('Error detaching transform controls:', error);
      }

      const helper = this.transformControls.getHelper();
      if (helper && this.sceneCoreService.scene.children.includes(helper)) {
        this.sceneCoreService.scene.remove(helper);
      }
    }

    this.sceneCoreService.render();
  }

  // Updated selectObject method in ObjectSelectionService
  public selectObject(object: THREE.Object3D): void {
    if (this.getSelectedObject() === object) return;

    this.setSelectedObject(object);

    this.originalPosition.copy(object.position);
    this.originalRotation.copy(object.rotation);
    this.originalScale.copy(object.scale);

    // Determine what to pass to the outline effect
    let objectsToOutline: THREE.Object3D[] = [];

    if (object instanceof THREE.Mesh) {
      // If selecting an individual mesh, we need to pass the mesh itself
      // but also ensure its parent hierarchy is considered
      objectsToOutline = [object];
      console.log(
        'Selecting individual mesh for outline:',
        object.name,
        object,
      );
    } else if ((object as any).isUserModel) {
      // If selecting a user model group, pass the entire group
      objectsToOutline = [object];
      console.log(
        'Selecting user model group for outline:',
        object.name,
        object,
      );
    } else {
      // Default case
      objectsToOutline = [object];
    }

    // Set the outline effect for the selected object(s)
    this.outlineEffectService.setSelectedObjects(objectsToOutline);

    this.updateTransformControls();
    this.sceneCoreService.render();
  }

  // Updated clearSelection method
  public clearSelection(): void {
    const object = this.getSelectedObject();
    if (!object) {
      // Already cleared, avoid unnecessary work
      return;
    }

    // Restore original materials
    object.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        this.originalMaterials.has(child.uuid)
      ) {
        child.material = this.originalMaterials.get(child.uuid);
        this.originalMaterials.delete(child.uuid);
      }
    });

    // Clear outline effect
    this.outlineEffectService.setSelectedObjects([]);

    // Update selection state
    this.setSelectedObject(null);
    this.updateTransformControls();
    this.sceneCoreService.render();
  }

  /** Get the currently selected object */
  public getSelectedObject(): THREE.Object3D | null {
    return this.selectedObject.value;
  }

  public getSelectedObject$() {
    return this.selectedObject.asObservable();
  }

  public setSelectedObject(value: THREE.Object3D | null): void {
    this.selectedObject.next(value);
  }
}
