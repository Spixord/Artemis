import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { TransformMode } from '@components/tool-shelf/tool-shelf.component';
import { ContextMenuService } from './context-menu.service';
import { OutlineEffectService } from './outline-effect.service';
import { ContextMenuItem } from '@components/context-menu/context-menu.component';
import { BehaviorSubject, debounceTime, map, Subject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class ObjectSelectionService {
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectedObjects = new BehaviorSubject<THREE.Object3D[]>([]);
  private transformControls!: TransformControls;
  private originalPosition: THREE.Vector3 = new THREE.Vector3();
  private originalRotation: THREE.Euler = new THREE.Euler();
  private originalScale: THREE.Vector3 = new THREE.Vector3(1, 1, 1);

  private originalTransforms = new Map<
    string,
    {
      position: THREE.Vector3;
      rotation: THREE.Euler;
      scale: THREE.Vector3;
    }
  >();

  public deleteRequested = new EventEmitter<THREE.Object3D>();
  public sceneTreeUpdateRequested = new EventEmitter<void>();

  private draggingChangedSubject = new Subject<boolean>();
  private isDragging = false;
  private lockSelection = false;
  private ignoreNextClick = false;
  private mouseDownPosition: { x: number; y: number } | null = null;
  public objectsDeleted = new EventEmitter<string[]>();
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly contextMenuService = inject(ContextMenuService);
  private readonly outlineEffectService = inject(OutlineEffectService);

  private primaryObject: THREE.Object3D | null = null;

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

    // Keep this render call - it's for real-time transform feedback
    this.transformControls.addEventListener('change', () => {
      this.handleTransformChange();
      this.sceneCoreService.render();
    });

    this.transformControls.addEventListener('dragging-changed', (event) => {
      const dragEvent = event as { value: boolean };
      this.isDragging = dragEvent.value;

      if (event.value) {
        this.lockSelection = true;
        // Store original positions when starting to drag
        this.storeOriginalTransforms();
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

    document.addEventListener('keydown', (event) => this.onKeyDown(event));

    this.contextMenuService.menuClosed.subscribe(() => {
      // Don't clear selection when context menu closes
    });
  }

  private storeOriginalTransforms(): void {
    const selectedObjects = this.getSelectedObjects();
    this.originalTransforms.clear();

    selectedObjects.forEach((obj) => {
      this.originalTransforms.set(obj.uuid, {
        position: obj.position.clone(),
        rotation: obj.rotation.clone(),
        scale: obj.scale.clone(),
      });
    });
  }

  private handleTransformChange(): void {
    if (!this.primaryObject || !this.isDragging) return;

    const selectedObjects = this.getSelectedObjects();
    if (selectedObjects.length <= 1) return;

    const primaryOriginal = this.originalTransforms.get(
      this.primaryObject.uuid,
    );
    if (!primaryOriginal) return;

    // Calculate the delta transformation from the primary object
    const deltaPosition = new THREE.Vector3().subVectors(
      this.primaryObject.position,
      primaryOriginal.position,
    );

    const deltaRotation = new THREE.Euler(
      this.primaryObject.rotation.x - primaryOriginal.rotation.x,
      this.primaryObject.rotation.y - primaryOriginal.rotation.y,
      this.primaryObject.rotation.z - primaryOriginal.rotation.z,
    );

    const deltaScale = new THREE.Vector3(
      this.primaryObject.scale.x / primaryOriginal.scale.x,
      this.primaryObject.scale.y / primaryOriginal.scale.y,
      this.primaryObject.scale.z / primaryOriginal.scale.z,
    );

    // Apply the same transformation to all other selected objects
    selectedObjects.forEach((obj) => {
      if (obj.uuid === this.primaryObject!.uuid) return;

      const objOriginal = this.originalTransforms.get(obj.uuid);
      if (!objOriginal) return;

      const mode = this.transformControls.mode;

      if (mode === 'translate') {
        obj.position.copy(objOriginal.position).add(deltaPosition);
      } else if (mode === 'rotate') {
        obj.rotation.set(
          objOriginal.rotation.x + deltaRotation.x,
          objOriginal.rotation.y + deltaRotation.y,
          objOriginal.rotation.z + deltaRotation.z,
        );
      } else if (mode === 'scale') {
        obj.scale.set(
          objOriginal.scale.x * deltaScale.x,
          objOriginal.scale.y * deltaScale.y,
          objOriginal.scale.z * deltaScale.z,
        );
      }
    });
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'a' || event.key === 'A') {
      this.selectAllMeshes();
    }
  }

  private onMouseDown(event: MouseEvent): void {
    this.mouseDownPosition = { x: event.clientX, y: event.clientY };
  }

  private onMouseUp(event: MouseEvent): void {
    if (!this.mouseDownPosition) return;

    const dx = event.clientX - this.mouseDownPosition.x;
    const dy = event.clientY - this.mouseDownPosition.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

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

    if (intersects.length > 0) {
      const selectedObject = intersects.find((obj) => {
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
        const meshToSelect = selectedObject.object;

        if (event.shiftKey) {
          this.toggleMeshSelection(meshToSelect);
        } else {
          this.selectSingleMesh(meshToSelect);
        }
      } else {
        if (!event.shiftKey) {
          this.clearSelection();
        }
      }
    } else {
      if (!event.shiftKey) {
        this.clearSelection();
      }
    }
  }

  private onMouseRightClick(event: MouseEvent): void {
    event.preventDefault();
    this.contextMenuService.close();

    const selectedObjects = this.getSelectedObjects();

    if (selectedObjects.length > 0) {
      let totalMeshCount = 0;

      selectedObjects.forEach((obj) => {
        if (obj instanceof THREE.Mesh) {
          totalMeshCount++;
        } else if ((obj as any).isUserModel) {
          obj.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              totalMeshCount++;
            }
          });
        }
      });

      const items: ContextMenuItem[] = [
        {
          label: `Delete Selected (${totalMeshCount})`,
          action: () => {
            this.deleteSelectedObjects();
            this.contextMenuService.close();
          },
        },
      ];

      this.contextMenuService.openContextMenu(event, items);
    }
  }

  private selectAllMeshes(): void {
    const allMeshes: THREE.Object3D[] = [];

    this.sceneCoreService.scene.traverse((child) => {
      if (child instanceof THREE.Mesh && (child.parent as any)?.isUserModel) {
        allMeshes.push(child);
      }
    });

    if (allMeshes.length > 0) {
      this.selectedObjects.next(allMeshes);
      this.updateTransformControls();
    }
  }

  public setTransformMode(mode: TransformMode): void {
    if (this.transformControls) {
      this.transformControls.setMode(mode);
    }
  }

  public resetTransform(mode: TransformMode): void {
    const objects = this.getSelectedObjects();
    if (objects.length === 0) return;

    objects.forEach((object) => {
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
    });

    this.sceneCoreService.render();
  }

  private deleteSelectedObjects(): void {
    const selectedObjects = this.getSelectedObjects();
    const objectsToDelete: THREE.Object3D[] = [];
    const modelsToDeleteFromDB: string[] = [];
    const parentModelsToCheck = new Set<THREE.Object3D>(); // Track parent models that might become empty

    selectedObjects.forEach((obj) => {
      if ((obj as any).isUserModel) {
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            objectsToDelete.push(child);
          }
        });
        objectsToDelete.push(obj);
        modelsToDeleteFromDB.push(obj.name);
      } else if (obj instanceof THREE.Mesh) {
        objectsToDelete.push(obj);
        let current: THREE.Object3D | null = obj.parent;
        while (current && current.type !== 'Scene') {
          if ((current as any).isUserModel) {
            parentModelsToCheck.add(current);
            modelsToDeleteFromDB.push(current.name);
            break;
          }
          current = current.parent;
        }
      }
    });

    objectsToDelete.forEach((obj) => {
      if (obj instanceof THREE.Mesh && obj.parent) {
        obj.parent.remove(obj);
        if (obj.geometry) obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((material) => {
            if (material.map) material.map.dispose();
            if (material.normalMap) material.normalMap.dispose();
            if (material.roughnessMap) material.roughnessMap.dispose();
            if (material.metalnessMap) material.metalnessMap.dispose();
            material.dispose();
          });
        } else {
          if (obj.material.map) obj.material.map.dispose();
          if (obj.material.normalMap) obj.material.normalMap.dispose();
          if (obj.material.roughnessMap) obj.material.roughnessMap.dispose();
          if (obj.material.metalnessMap) obj.material.metalnessMap.dispose();
          obj.material.dispose();
        }
      } else if ((obj as any).isUserModel && obj.parent) {
        obj.parent.remove(obj);
      }
    });

    // Check parent models and remove them if they're now empty
    parentModelsToCheck.forEach((parentModel) => {
      let hasMeshes = false;
      parentModel.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          hasMeshes = true;
        }
      });

      if (!hasMeshes && parentModel.parent) {
        console.log(`Removing empty parent model: ${parentModel.name}`);
        parentModel.parent.remove(parentModel);

        if (!modelsToDeleteFromDB.includes(parentModel.name)) {
          modelsToDeleteFromDB.push(parentModel.name);
        }
      }
    });

    this.clearSelection();

    this.sceneTreeUpdateRequested.emit();

    this.objectsDeleted.emit([...new Set(modelsToDeleteFromDB)]);
    this.sceneCoreService.render();
  }

  private selectSingleMesh(mesh: THREE.Object3D): void {
    this.selectedObjects.next([mesh]);
    this.updateTransformControls();
  }

  private toggleMeshSelection(mesh: THREE.Object3D): void {
    const currentSelection = this.getSelectedObjects();
    const index = currentSelection.findIndex((obj) => obj.uuid === mesh.uuid);

    if (index >= 0) {
      const newSelection = currentSelection.filter(
        (obj) => obj.uuid !== mesh.uuid,
      );
      this.selectedObjects.next(newSelection);
    } else {
      const newSelection = [...currentSelection, mesh];
      this.selectedObjects.next(newSelection);
    }

    this.updateTransformControls();
  }

  private updateTransformControls(): void {
    const selectedObjects = this.getSelectedObjects();

    if (selectedObjects.length >= 1) {
      this.primaryObject = selectedObjects[0];

      this.transformControls.attach(this.primaryObject);

      const helper = this.transformControls.getHelper();
      if (helper && !this.sceneCoreService.scene.children.includes(helper)) {
        this.sceneCoreService.scene.add(helper);
      }

      this.originalPosition.copy(this.primaryObject.position);
      this.originalRotation.copy(this.primaryObject.rotation);
      this.originalScale.copy(this.primaryObject.scale);

      this.transformControls.showX = true;
      this.transformControls.showY = true;
      this.transformControls.showZ = true;
      this.transformControls.enabled = true;
    } else {
      this.primaryObject = null;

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
  }

  public selectObject(object: THREE.Object3D): void {
    const currentSelection = this.getSelectedObjects();
    if (currentSelection.includes(object)) return;

    this.selectedObjects.next([object]);

    this.originalPosition.copy(object.position);
    this.originalRotation.copy(object.rotation);
    this.originalScale.copy(object.scale);

    this.updateTransformControls();
  }

  public clearSelection(): void {
    const objects = this.getSelectedObjects();
    if (objects.length === 0) {
      return;
    }

    this.selectedObjects.next([]);
    this.originalTransforms.clear();
    this.updateTransformControls();
  }

  public getSelectedObjects(): THREE.Object3D[] {
    return this.selectedObjects.value;
  }

  public getSelectedObject(): THREE.Object3D | null {
    const objects = this.getSelectedObjects();
    return objects.length > 0 ? objects[0] : null;
  }

  public getSelectedObjects$() {
    return this.selectedObjects.asObservable();
  }

  public getSelectedObject$() {
    return this.selectedObjects
      .asObservable()
      .pipe(
        map((objects: THREE.Object3D[]) =>
          objects.length > 0 ? objects[0] : null,
        ),
      );
  }

  public setSelectedObject(value: THREE.Object3D | null): void {
    if (value) {
      this.selectedObjects.next([value]);
    } else {
      this.selectedObjects.next([]);
    }
  }

  public toggleObjectSelection(object: THREE.Object3D): void {
    const currentSelection = this.getSelectedObjects();
    const index = currentSelection.findIndex((obj) => obj.uuid === object.uuid);

    if (index >= 0) {
      // Remove from selection
      const newSelection = currentSelection.filter(
        (obj) => obj.uuid !== object.uuid,
      );
      this.selectedObjects.next(newSelection);
    } else {
      const newSelection = [...currentSelection, object];
      this.selectedObjects.next(newSelection);
    }

    this.updateTransformControls();
  }
}
