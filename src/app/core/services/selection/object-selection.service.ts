import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { ContextMenuService } from '@services/core/context-menu.service';
import { ContextMenuItem } from '@core/components/context-menu/context-menu.component';
import { BehaviorSubject, map, Observable, Subject, takeUntil } from 'rxjs';
import { BaseThreeService } from '@services/core/base-three.service';
import { MousePosition, OriginalTransform } from '@interfaces/object-selection';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { OverlayType } from '@core/domains/modeling/types/overlay.types';

export type TransformMode = 'cursor' | 'translate' | 'rotate' | 'scale';

export interface VertexSelection {
  object: THREE.Object3D;
  vertexIndex: number;
}

export interface EdgeSelection {
  object: THREE.Object3D;
  edgeIndex: number;
}

export interface FaceSelection {
  object: THREE.Object3D;
  faceIndex: number;
}

@Injectable({
  providedIn: 'root',
})
export class ObjectSelectionService extends BaseThreeService {
  private activeMode: TransformMode = 'cursor';
  private static readonly MOUSE_DRAG_THRESHOLD = 5;
  private static readonly DEBOUNCE_TIME = 200;
  private static readonly MAX_RECURSION_DEPTH = 20;

  private readonly raycaster = new THREE.Raycaster();
  private readonly mouse = new THREE.Vector2();
  private transformControls!: TransformControls;

  private readonly selectedObjects = new BehaviorSubject<THREE.Object3D[]>([]);
  private readonly lastSelectedObjects = new BehaviorSubject<THREE.Object3D[]>(
    [],
  );
  private readonly draggingChangedSubject = new Subject<boolean>();
  private readonly originalTransforms = new Map<string, OriginalTransform>();

  private readonly originalPosition = new THREE.Vector3();
  private readonly originalRotation = new THREE.Euler();
  private readonly originalScale = new THREE.Vector3(1, 1, 1);

  private isDragging = false;
  private lockSelection = false;
  private ignoreNextClick = false;
  private mouseDownPosition: MousePosition | null = null;
  private primaryObject: THREE.Object3D | null = null;
  private enabled = true;
  private selectionLocked = false;

  public readonly sceneTreeUpdateRequested = new EventEmitter<void>();
  public readonly objectsDeleted = new EventEmitter<string[]>();

  private readonly selectedVertex = new BehaviorSubject<VertexSelection | null>(
    null,
  );
  private readonly selectedEdge = new BehaviorSubject<EdgeSelection | null>(
    null,
  );
  private readonly selectedFace = new BehaviorSubject<FaceSelection | null>(
    null,
  );

  private selectedSubElements = new Map<string, number[]>(); // meshUuid -> [indices]
  private currentSubElementType: OverlayType = OverlayType.FACE;

  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly contextMenuService = inject(ContextMenuService);
  private readonly overlayService = inject(OverlayService);

  constructor() {
    super();
  }

  public initialize(): void {
    this.initializeTransformControls();
    this.setupEventListeners();
    this.setupRxJSSubscriptions();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearSelection();
    }
  }

  private initializeTransformControls(): void {
    this.transformControls = new TransformControls(
      this.sceneCoreService.camera,
      this.sceneCoreService.renderer.domElement,
    );

    this.clearTransformControlsHelpers();

    this.patchHelperUpdateMatrixWorld();

    this.transformControls.setMode('translate');

    this.addDisposable(() => {
      if (this.transformControls) {
        this.transformControls.detach();
        this.disposeThreeResource(this.transformControls);
      }
    });
  }

  private clearTransformControlsHelpers(): void {
    const tc: any = this.transformControls;
    const helperMap: Record<string, THREE.Object3D> = tc._gizmo?.helper || {};

    Object.values(helperMap).forEach((group: any) => {
      if (typeof group.clear === 'function') {
        group.clear();
      } else {
        while (group.children.length) {
          const child = group.children[0];
          group.remove(child);
          this.disposeObject3D(child);
        }
      }
    });
  }

  private patchHelperUpdateMatrixWorld(): void {
    const helper = this.transformControls.getHelper();
    if (!helper) return;

    // Exclude transformControls helpers from actual scene data
    helper.userData['isUserAsset'] = false;

    let depth = 0;
    const originalUpdateMatrixWorld = helper.updateMatrixWorld.bind(helper);

    helper.updateMatrixWorld = (force?: boolean) => {
      depth++;
      try {
        if (depth > ObjectSelectionService.MAX_RECURSION_DEPTH) {
          console.warn('Max recursion depth reached in updateMatrixWorld');
          return;
        }
        originalUpdateMatrixWorld(force);
      } finally {
        depth--;
      }
    };
  }

  private setupEventListeners(): void {
    const domElement = this.sceneCoreService.renderer.domElement;

    const onTransformChange = () => {
      this.handleTransformChange();
      this.sceneCoreService.render();
    };

    const onDraggingChanged = (event: any) => {
      this.handleDraggingChanged(event);
    };

    this.transformControls.addEventListener('change', onTransformChange);
    this.transformControls.addEventListener(
      'dragging-changed',
      onDraggingChanged,
    );

    const onMouseDown = (event: MouseEvent) => this.onMouseDown(event);
    const onMouseUp = (event: MouseEvent) => this.onMouseUp(event);
    const onClick = (event: MouseEvent) => this.onMouseClick(event);
    const onContextMenu = (event: MouseEvent) => this.onMouseRightClick(event);

    domElement.addEventListener('mousedown', onMouseDown);
    domElement.addEventListener('mouseup', onMouseUp);
    domElement.addEventListener('click', onClick);
    domElement.addEventListener('contextmenu', onContextMenu);

    this.addDisposable(() => {
      this.transformControls.removeEventListener('change', onTransformChange);
      this.transformControls.removeEventListener(
        'dragging-changed',
        onDraggingChanged,
      );

      domElement.removeEventListener('mousedown', onMouseDown);
      domElement.removeEventListener('mouseup', onMouseUp);
      domElement.removeEventListener('click', onClick);
      domElement.removeEventListener('contextmenu', onContextMenu);
    });
  }

  private setupRxJSSubscriptions(): void {
    const debouncedDraggingSubject = this.createDebouncedSubject<boolean>(
      ObjectSelectionService.DEBOUNCE_TIME,
    );

    debouncedDraggingSubject.subscribe((dragging) => {
      if (!dragging) {
        this.lockSelection = false;
      }
    });

    this.draggingChangedSubject
      .pipe(takeUntil(this.destroy$))
      .subscribe((dragging) => {
        debouncedDraggingSubject.next(dragging);
      });
  }

  private handleDraggingChanged(event: any): void {
    const dragEvent = event as { value: boolean };
    this.isDragging = dragEvent.value;

    if (dragEvent.value) {
      this.lockSelection = true;
      this.storeOriginalTransforms();
    }

    this.draggingChangedSubject.next(this.isDragging);
    this.cameraControlsService.controls.enabled = !dragEvent.value;
  }

  private storeOriginalTransforms(): void {
    const selectedObjects = this.getSelectedObjects();
    this.clearOriginalTransforms();

    selectedObjects.forEach((obj) => {
      this.originalTransforms.set(obj.uuid, {
        position: obj.position.clone(),
        rotation: obj.rotation.clone(),
        scale: obj.scale.clone(),
      });
    });
  }

  private clearOriginalTransforms(): void {
    // Dispose of cloned vectors/eulers if needed
    this.originalTransforms.forEach((transform) => {});
    this.originalTransforms.clear();
  }

  private handleTransformChange(): void {
    if (!this.primaryObject || !this.isDragging) return;

    // Update directional light helper if we're transforming a light
    if (this.primaryObject instanceof THREE.DirectionalLight) {
      // Find and update the helper
      const helper = this.sceneCoreService.scene.getObjectByName(
        'Default Directional Light Helper',
      ) as THREE.DirectionalLightHelper;
      if (helper) {
        helper.update();
      }
    }

    const selectedObjects = this.getSelectedObjects();
    if (selectedObjects.length <= 1) {
      this.sceneCoreService.render();
      return;
    }

    const primaryOriginal = this.originalTransforms.get(
      this.primaryObject.uuid,
    );
    if (!primaryOriginal) return;

    this.applyTransformToSelection(selectedObjects, primaryOriginal);
  }

  private applyTransformToSelection(
    selectedObjects: THREE.Object3D[],
    primaryOriginal: OriginalTransform,
  ): void {
    const deltaPosition = new THREE.Vector3().subVectors(
      this.primaryObject!.position,
      primaryOriginal.position,
    );

    const deltaRotation = new THREE.Euler(
      this.primaryObject!.rotation.x - primaryOriginal.rotation.x,
      this.primaryObject!.rotation.y - primaryOriginal.rotation.y,
      this.primaryObject!.rotation.z - primaryOriginal.rotation.z,
    );

    const deltaScale = new THREE.Vector3(
      this.primaryObject!.scale.x / primaryOriginal.scale.x,
      this.primaryObject!.scale.y / primaryOriginal.scale.y,
      this.primaryObject!.scale.z / primaryOriginal.scale.z,
    );

    const mode = this.transformControls.mode;

    selectedObjects.forEach((obj) => {
      if (obj.uuid === this.primaryObject!.uuid) return;

      const objOriginal = this.originalTransforms.get(obj.uuid);
      if (!objOriginal) return;

      this.applyTransformToObject(
        obj,
        objOriginal,
        mode,
        deltaPosition,
        deltaRotation,
        deltaScale,
      );
    });
  }

  private applyTransformToObject(
    obj: THREE.Object3D,
    objOriginal: OriginalTransform,
    mode: string,
    deltaPosition: THREE.Vector3,
    deltaRotation: THREE.Euler,
    deltaScale: THREE.Vector3,
  ): void {
    switch (mode) {
      case 'translate':
        obj.position.copy(objOriginal.position).add(deltaPosition);
        break;
      case 'rotate':
        obj.rotation.set(
          objOriginal.rotation.x + deltaRotation.x,
          objOriginal.rotation.y + deltaRotation.y,
          objOriginal.rotation.z + deltaRotation.z,
        );
        break;
      case 'scale':
        obj.scale.set(
          objOriginal.scale.x * deltaScale.x,
          objOriginal.scale.y * deltaScale.y,
          objOriginal.scale.z * deltaScale.z,
        );
        break;
    }
  }

  public setSelectionLocked(locked: boolean): void {
    this.selectionLocked = locked;

    if (locked) {
      return;
    }
  }

  private onMouseDown(event: MouseEvent): void {
    if (this.selectionLocked) return;
    this.mouseDownPosition = { x: event.clientX, y: event.clientY };
  }

  private onMouseUp(event: MouseEvent): void {
    if (this.selectionLocked) return;
    if (!this.mouseDownPosition) return;

    const distance = this.calculateMouseDistance(event, this.mouseDownPosition);

    if (distance > ObjectSelectionService.MOUSE_DRAG_THRESHOLD) {
      this.ignoreNextClick = true;
    }

    this.mouseDownPosition = null;
  }

  private onMouseClick(event: MouseEvent): void {
    if (this.selectionLocked) return;
    if (this.shouldIgnoreClick()) {
      this.ignoreNextClick = false;
      return;
    }

    this.updateMouseCoordinates(event);
    this.raycaster.setFromCamera(this.mouse, this.sceneCoreService.camera);

    const intersects = this.raycaster.intersectObjects(
      this.sceneCoreService.scene.children,
      true,
    );

    this.handleClickIntersections(intersects, event);
  }

  private onMouseRightClick(event: MouseEvent): void {
    if (this.selectionLocked) return;
    event.preventDefault();
    this.contextMenuService.close();

    const selectedObjects = this.getSelectedObjects();
    if (selectedObjects.length === 0) return;

    const totalMeshCount = this.calculateTotalMeshCount(selectedObjects);
    const contextItems = this.createContextMenuItems(totalMeshCount);

    this.contextMenuService.openContextMenu(event, contextItems);
  }

  private calculateMouseDistance(
    event: MouseEvent,
    startPosition: MousePosition,
  ): number {
    const dx = event.clientX - startPosition.x;
    const dy = event.clientY - startPosition.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private shouldIgnoreClick(): boolean {
    return this.isDragging || this.lockSelection || this.ignoreNextClick;
  }

  private updateMouseCoordinates(event: MouseEvent): void {
    const rect =
      this.sceneCoreService.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private updateDirectionalLightTarget(): void {
    const selectedObjects = this.getSelectedObjects();
    selectedObjects.forEach((obj) => {
      if (obj.type === 'DirectionalLightHelper') {
        const helper = obj as THREE.DirectionalLightHelper;
        const light = helper.light;

        // Keep the target at origin when moving the light
        if (this.transformControls.mode === 'translate') {
          light.target.position.set(0, 0, 0);
          light.target.updateMatrixWorld();
        }
      } else if (obj instanceof THREE.DirectionalLight) {
        // Keep the target at origin when moving the light directly
        if (this.transformControls.mode === 'translate') {
          obj.target.position.set(0, 0, 0);
          obj.target.updateMatrixWorld();
        }
      }
    });
  }

  private handleClickIntersections(
    intersects: THREE.Intersection[],
    event: MouseEvent,
  ): void {
    if (intersects.length > 0) {
      const selectedIntersection = this.findSelectableObject(intersects);

      if (selectedIntersection) {
        let objectToSelect: THREE.Object3D = selectedIntersection.object;

        // Handle DirectionalLightHelper selection
        if (
          objectToSelect.type === 'Line' &&
          objectToSelect.parent?.type === 'DirectionalLightHelper'
        ) {
          objectToSelect = objectToSelect.parent;
        }

        if (event.shiftKey) {
          this.toggleMeshSelection(objectToSelect);
        } else {
          this.selectSingleMesh(objectToSelect);
        }
      } else if (!event.shiftKey) {
        this.clearSelection();
      }
    } else if (!event.shiftKey) {
      this.clearSelection();
    }
  }

  private findSelectableObject(
    intersects: THREE.Intersection[],
  ): THREE.Intersection | undefined {
    return intersects.find((intersection) => {
      const obj = intersection.object;

      // Check for DirectionalLightHelper
      if (
        obj.type === 'Line' &&
        obj.parent &&
        obj.parent.type === 'DirectionalLightHelper'
      ) {
        return true;
      }

      // Check for DirectionalLightHelper itself
      if (obj.type === 'DirectionalLightHelper') {
        return true;
      }

      if (obj.type === 'Mesh') {
        if (obj.userData['isUserAsset'] === true) {
          return true;
        }
        let current: THREE.Object3D | null = obj;
        while (current) {
          if (current.userData['isUserAsset'] === true) {
            return true;
          }
          current = current.parent;
        }
      }

      return obj instanceof THREE.Light;
    });
  }

  private calculateTotalMeshCount(objects: THREE.Object3D[]): number {
    let totalMeshCount = 0;

    objects.forEach((obj) => {
      if (obj instanceof THREE.Mesh) {
        totalMeshCount++;
      } else if (obj.userData['isUserAsset']) {
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            totalMeshCount++;
          }
        });
      }
    });

    return totalMeshCount;
  }

  private createContextMenuItems(meshCount: number): ContextMenuItem[] {
    return [
      {
        label: `Delete Selected (${meshCount})`,
        action: () => {
          this.deleteSelectedObjects();
          this.contextMenuService.close();
        },
      },
    ];
  }

  public selectAllMeshes(): void {
    if (this.selectionLocked) return;
    const allMeshes = this.findAllUserMeshes();

    if (allMeshes.length > 0) {
      this.setSelectedObjects(allMeshes);
      this.updateTransformControls();
    }
  }

  private findAllUserMeshes(): THREE.Object3D[] {
    const allMeshes: THREE.Object3D[] = [];

    this.sceneCoreService.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        if (child.userData['isUserAsset']) {
          allMeshes.push(child);
        } else if (child.parent?.userData['isUserAsset']) {
          allMeshes.push(child);
        }
      }
    });

    return allMeshes;
  }

  public setTransformMode(mode: TransformMode): void {
    this.activeMode = mode;
    if (mode === 'cursor') {
      this.detachTransformControls();
    } else if (this.transformControls) {
      this.transformControls.setMode(mode);
      const selectedObjects = this.getSelectedObjects();
      if (selectedObjects.length > 0 && !this.primaryObject) {
        this.attachTransformControls(selectedObjects[0]);
      }
    }
  }

  public resetTransform(mode: TransformMode): void {
    const objects = this.getSelectedObjects();
    if (objects.length === 0) return;

    objects.forEach((object) => {
      this.resetObjectTransform(object, mode);
    });

    this.sceneCoreService.render();
  }

  private resetObjectTransform(
    object: THREE.Object3D,
    mode: TransformMode,
  ): void {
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
  }

  public isSelectionLocked(): boolean {
    return this.selectionLocked;
  }

  private deleteSelectedObjects(): void {
    const selectedObjects = this.getSelectedObjects();
    const { objectsToDelete, modelsToDeleteFromDB, parentModelsToCheck } =
      this.categorizeObjectsForDeletion(selectedObjects);

    this.clearSelection();

    this.removeAndDisposeObjects(objectsToDelete);

    this.cleanupEmptyParentModels(parentModelsToCheck, modelsToDeleteFromDB);

    this.sceneTreeUpdateRequested.emit();
    this.objectsDeleted.emit([...new Set(modelsToDeleteFromDB)]);
    this.sceneCoreService.render();
  }

  private categorizeObjectsForDeletion(selectedObjects: THREE.Object3D[]) {
    const objectsToDelete: THREE.Object3D[] = [];
    const modelsToDeleteFromDB: string[] = [];
    const parentModelsToCheck = new Set<THREE.Object3D>();

    selectedObjects.forEach((obj) => {
      if (obj.userData['isUserAsset']) {
        this.addUserModelForDeletion(
          obj,
          objectsToDelete,
          modelsToDeleteFromDB,
        );
      } else if (obj instanceof THREE.Mesh) {
        this.addMeshForDeletion(
          obj,
          objectsToDelete,
          modelsToDeleteFromDB,
          parentModelsToCheck,
        );
      } else if (obj instanceof THREE.Light) {
        // Add light deletion handling
        objectsToDelete.push(obj);
        if (obj.name) {
          modelsToDeleteFromDB.push(obj.name);
        }
      }
    });

    return { objectsToDelete, modelsToDeleteFromDB, parentModelsToCheck };
  }

  private addUserModelForDeletion(
    obj: THREE.Object3D,
    objectsToDelete: THREE.Object3D[],
    modelsToDeleteFromDB: string[],
  ): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        objectsToDelete.push(child);
      }
    });
    objectsToDelete.push(obj);
    modelsToDeleteFromDB.push(obj.name);
  }

  private addMeshForDeletion(
    obj: THREE.Mesh,
    objectsToDelete: THREE.Object3D[],
    modelsToDeleteFromDB: string[],
    parentModelsToCheck: Set<THREE.Object3D>,
  ): void {
    objectsToDelete.push(obj);

    let current: THREE.Object3D | null = obj.parent;
    while (current && current.type !== 'Scene') {
      if (current.userData['isUserAsset']) {
        parentModelsToCheck.add(current);
        modelsToDeleteFromDB.push(current.name);
        break;
      }
      current = current.parent;
    }
  }

  private removeAndDisposeObjects(objectsToDelete: THREE.Object3D[]): void {
    objectsToDelete.forEach((obj) => {
      if (obj instanceof THREE.Mesh) {
        this.disposeMesh(obj);
      } else if (obj instanceof THREE.Light) {
        // Handle light removal
        if (obj.parent) {
          obj.parent.remove(obj);
        }
        // Remove light helper if it exists
        const helper = obj.children.find((child) =>
          child.name?.includes('Helper'),
        );
        if (helper && helper.parent) {
          helper.parent.remove(helper);
        }
        this.disposeObject3D(obj);
      } else if (obj.userData['isUserAsset'] && obj.parent) {
        obj.parent.remove(obj);
        this.disposeObject3D(obj);
      }
    });
  }

  private cleanupEmptyParentModels(
    parentModelsToCheck: Set<THREE.Object3D>,
    modelsToDeleteFromDB: string[],
  ): void {
    parentModelsToCheck.forEach((parentModel) => {
      const hasMeshes = this.hasChildMeshes(parentModel);

      if (!hasMeshes && parentModel.parent) {
        parentModel.parent.remove(parentModel);
        this.disposeObject3D(parentModel);

        if (!modelsToDeleteFromDB.includes(parentModel.name)) {
          modelsToDeleteFromDB.push(parentModel.name);
        }
      }
    });
  }

  private hasChildMeshes(object: THREE.Object3D): boolean {
    let hasMeshes = false;
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        hasMeshes = true;
      }
    });
    return hasMeshes;
  }

  private selectSingleMesh(mesh: THREE.Object3D): void {
    this.setSelectedObjects([mesh]);
    this.updateTransformControls();
  }

  private toggleMeshSelection(mesh: THREE.Object3D): void {
    const currentSelection = this.getSelectedObjects();
    const index = currentSelection.findIndex((obj) => obj.uuid === mesh.uuid);

    const newSelection =
      index >= 0
        ? currentSelection.filter((obj) => obj.uuid !== mesh.uuid)
        : [...currentSelection, mesh];

    this.setSelectedObjects(newSelection);
    this.updateTransformControls();
  }

  private updateTransformControls(): void {
    if (this.activeMode === 'cursor') {
      this.detachTransformControls();
      return;
    }

    const selectedObjects = this.getSelectedObjects();

    if (selectedObjects.length >= 1) {
      this.attachTransformControls(selectedObjects[0]);
    } else {
      this.detachTransformControls();
    }
  }

  private attachTransformControls(primaryObject: THREE.Object3D): void {
    // If it's a DirectionalLightHelper, attach to the actual light
    let targetObject = primaryObject;
    if (primaryObject.type === 'DirectionalLightHelper') {
      const helper = primaryObject as THREE.DirectionalLightHelper;
      targetObject = helper.light;
    }

    this.primaryObject = targetObject;
    this.transformControls.attach(this.primaryObject);

    const helper = this.transformControls.getHelper();
    if (helper && !this.sceneCoreService.scene.children.includes(helper)) {
      this.sceneCoreService.scene.add(helper);
    }

    this.storeOriginalTransform(this.primaryObject);
    this.enableTransformControls();
  }

  private detachTransformControls(): void {
    this.primaryObject = null;

    try {
      this.transformControls.detach();
    } catch (error) {
      console.error('Error detaching transform controls:', error);
    }

    const helper = this.transformControls.getHelper();
    if (helper && this.sceneCoreService.scene.children.includes(helper)) {
      this.sceneCoreService.scene.remove(helper);
    }
  }

  private storeOriginalTransform(object: THREE.Object3D): void {
    this.originalPosition.copy(object.position);
    this.originalRotation.copy(object.rotation);
    this.originalScale.copy(object.scale);
  }

  private enableTransformControls(): void {
    this.transformControls.showX = true;
    this.transformControls.showY = true;
    this.transformControls.showZ = true;
    this.transformControls.enabled = true;
  }

  setSelectedObjects(selectedObjects: THREE.Object3D[]): void {
    if (selectedObjects.length > 0) {
      this.setLastSelectedObjects(selectedObjects);
    }
    this.selectedObjects.next(selectedObjects);
  }

  public selectObject(object: THREE.Object3D): void {
    if (this.selectionLocked) return;
    const currentSelection = this.getSelectedObjects();
    if (currentSelection.includes(object)) return;

    this.setSelectedObjects([object]);
    this.storeOriginalTransform(object);
    this.updateTransformControls();

    // Clear sub-selections when object changes
    this.selectedVertex.next(null);
    this.selectedEdge.next(null);
    this.selectedFace.next(null);
  }

  public getSelectedVertex$(): Observable<VertexSelection | null> {
    return this.selectedVertex.asObservable().pipe(takeUntil(this.destroy$));
  }

  public getSelectedEdge$(): Observable<EdgeSelection | null> {
    return this.selectedEdge.asObservable().pipe(takeUntil(this.destroy$));
  }

  public getSelectedFace$(): Observable<FaceSelection | null> {
    return this.selectedFace.asObservable().pipe(takeUntil(this.destroy$));
  }

  public selectVertex(object: THREE.Object3D, vertexIndex: number): void {
    this.selectedVertex.next({ object, vertexIndex });
    this.selectedEdge.next(null);
    this.selectedFace.next(null);

    this.selectSubElement(object, [vertexIndex], OverlayType.VERTEX);
  }

  public selectEdge(object: THREE.Object3D, edgeIndex: number): void {
    this.selectedEdge.next({ object, edgeIndex });
    this.selectedVertex.next(null);
    this.selectedFace.next(null);

    this.selectSubElement(object, [edgeIndex], OverlayType.EDGE);
  }

  public selectFace(object: THREE.Object3D, faceIndex: number): void {
    this.selectedFace.next({ object, faceIndex });
    this.selectedVertex.next(null);
    this.selectedEdge.next(null);

    this.selectSubElement(object, [faceIndex], OverlayType.FACE);
  }

  private selectSubElement(
    mesh: THREE.Object3D,
    indices: number[],
    type: OverlayType,
  ): void {
    const meshUuid = mesh.uuid;

    // If selection type changes, clear previous selection
    if (type !== this.currentSubElementType) {
      this.selectedSubElements.clear();
      this.currentSubElementType = type;
    }

    // Get current selection for this mesh
    const currentSelection = this.selectedSubElements.get(meshUuid) || [];

    // Toggle selection
    const indexSet = new Set(currentSelection);
    indices.forEach((idx) => {
      if (indexSet.has(idx)) indexSet.delete(idx);
      else indexSet.add(idx);
    });

    const newSelection = Array.from(indexSet);
    this.selectedSubElements.set(meshUuid, newSelection);

    // Update overlay (use injected overlayService)
    this.overlayService.updateSelection(meshUuid, newSelection);

    console.log(`Selected ${type}:`, newSelection, `on mesh ${meshUuid}`);
  }

  public getSelectedSubElements(): number[] {
    const obj = this.getSelectedObject();
    if (!obj) return [];
    return this.selectedSubElements.get(obj.uuid) || [];
  }

  public getCurrentSubElementType(): OverlayType {
    return this.currentSubElementType;
  }

  public clearSubElementSelection(): void {
    const meshUuid = this.getSelectedObject()?.uuid;
    if (meshUuid) {
      this.selectedSubElements.delete(meshUuid);
      this.overlayService.clearSelection(meshUuid);
    }
  }

  public getSelectedVertex(): VertexSelection | null {
    return this.selectedVertex.value;
  }

  public getSelectedEdge(): EdgeSelection | null {
    return this.selectedEdge.value;
  }

  public getSelectedFace(): FaceSelection | null {
    return this.selectedFace.value;
  }

  public clearSelection(): void {
    if (this.selectionLocked) return;
    const objects = this.getSelectedObjects();

    // Clear overlay selections
    objects.forEach((obj) => {
      this.overlayService.clearSelection(obj.uuid);
    });

    if (
      objects.length === 0 &&
      !this.selectedVertex.value &&
      !this.selectedEdge.value &&
      !this.selectedFace.value
    )
      return;

    this.setSelectedObjects([]);
    this.clearOriginalTransforms();
    this.updateTransformControls();

    // Clear sub-selections
    this.selectedVertex.next(null);
    this.selectedEdge.next(null);
    this.selectedFace.next(null);
  }

  public toggleObjectSelection(object: THREE.Object3D): void {
    if (this.selectionLocked) return;
    const currentSelection = this.getSelectedObjects();
    const index = currentSelection.findIndex((obj) => obj.uuid === object.uuid);

    const newSelection =
      index >= 0
        ? currentSelection.filter((obj) => obj.uuid !== object.uuid)
        : [...currentSelection, object];

    this.setSelectedObjects(newSelection);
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
    return this.selectedObjects.asObservable().pipe(takeUntil(this.destroy$));
  }

  public getSelectedObject$() {
    return this.selectedObjects.asObservable().pipe(
      map((objects: THREE.Object3D[]) =>
        objects.length > 0 ? objects[0] : null,
      ),
      takeUntil(this.destroy$),
    );
  }

  public getLastSelectedObject$() {
    return this.lastSelectedObjects.asObservable().pipe(
      map((objects: THREE.Object3D[]) =>
        objects.length > 0 ? objects[0] : null,
      ),
      takeUntil(this.destroy$),
    );
  }

  public override ngOnDestroy(): void {
    this.clearSelection();
    this.clearOriginalTransforms();

    this.selectedObjects.complete();
    this.draggingChangedSubject.complete();

    this.selectedVertex.complete();
    this.selectedEdge.complete();
    this.selectedFace.complete();

    this.sceneTreeUpdateRequested.complete();
    this.objectsDeleted.complete();

    super.ngOnDestroy();
  }

  public getMaterialRequiredAttributes(currentUuid: string) {
    const obj = this.sceneCoreService.scene.getObjectByProperty(
      'uuid',
      currentUuid,
    );
    let rootNode = obj;
    while (rootNode?.parent) {
      rootNode = rootNode.parent;
    }

    const groupName = rootNode?.name || obj?.name || null;
    return [groupName, obj?.name];
  }

  public getLastSelectedObjects(): THREE.Object3D[] {
    return this.lastSelectedObjects.value;
  }

  public getLastSelectedObject(): THREE.Object3D | null {
    const objects = this.getLastSelectedObjects();
    return objects.length > 0 ? objects[0] : null;
  }

  setLastSelectedObjects(obj: THREE.Object3D[]): void {
    this.lastSelectedObjects.next(obj);
  }
}
