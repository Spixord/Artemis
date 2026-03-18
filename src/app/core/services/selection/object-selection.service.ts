import { EventEmitter, inject, Injectable, signal } from '@angular/core';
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
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { OutlineEffectService } from '@services/selection/outline-effect.service';

export type TransformMode = 'cursor' | 'translate' | 'rotate' | 'scale';

@Injectable({ providedIn: 'root' })
export class ObjectSelectionService extends BaseThreeService {
  private activeMode: TransformMode = 'cursor';
  private static readonly MOUSE_DRAG_THRESHOLD = 5;
  private static readonly DEBOUNCE_TIME = 200;
  private static readonly MAX_RECURSION_DEPTH = 20;

  private readonly mouse = new THREE.Vector2();
  private transformControls!: TransformControls;

  // Three.js object selection
  private readonly lastSelectedObjects = new BehaviorSubject<THREE.Object3D[]>([]);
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

  private readonly selectedWasmMesh = signal<number | undefined>(undefined);

  private selectedSubElements = new Map<number, number[]>(); // wasmHandle -> indices
  private currentSubElementType: OverlayType = OverlayType.FACE;

  private enabled = true;
  private selectionLocked = false;
  private lastSelectedGroupName!: string;

  readonly sceneTreeUpdateRequested = new EventEmitter<void>();
  readonly objectsDeleted = new EventEmitter<string[]>();

  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly contextMenuService = inject(ContextMenuService);
  private readonly overlayService = inject(OverlayService);
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly outlineEffectService = inject(OutlineEffectService);

  constructor() {
    super();
  }

  initialize(): void {
    this.initializeTransformControls();
    this.setupEventListeners();
    this.setupRxJSSubscriptions();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearSelection();
    }
  }

  getSelectedWasmMesh(): number | undefined {
    return this.selectedWasmMesh();
  }

  selectWasmMesh(wasmHandle: number): void {
    if (this.selectionLocked) {
      return;
    }

    this.selectedWasmMesh.set(wasmHandle);

    this.outlineEffectService.setSelectedHandle(wasmHandle + 1);

    try {
      this.wasmLoaderService.setSelectedHandle(wasmHandle + 1);
    } catch {
      /* not ready */
    }
  }

  /**
   * Deselect the current mesh.
   */
  clearWasmMesh(): void {
    const mesh = this.selectedWasmMesh();
    if (mesh === undefined) {
      return;
    }

    this.overlayService.clearSelection(mesh);
    this.selectedSubElements.delete(mesh);

    this.selectedWasmMesh.set(undefined);

    this.outlineEffectService.setSelectedHandle(0);

    try {
      this.wasmLoaderService.setSelectedHandle(0);
    } catch {
      /* not ready */
    }
  }

  clearSelection(): void {
    if (this.selectionLocked) {
      return;
    }
    this.clearWasmMesh();
  }

  getLastSelectedObject$(): Observable<THREE.Object3D | null> {
    return this.lastSelectedObjects.asObservable().pipe(
      map((objs) => (objs.length > 0 ? objs[0] : null)),
      takeUntil(this.destroy$),
    );
  }

  private _selectSubElement(wasmHandle: number, indices: number[], type: OverlayType): void {
    if (type !== this.currentSubElementType) {
      this.selectedSubElements.clear();
      this.currentSubElementType = type;
    }
    const current = this.selectedSubElements.get(wasmHandle) ?? [];
    const set = new Set(current);
    indices.forEach((i) => (set.has(i) ? set.delete(i) : set.add(i)));
    this.selectedSubElements.set(wasmHandle, [...set]);
  }

  getSelectedSubElements(): number[] {
    const h = this.getSelectedWasmMesh();
    return h !== undefined ? (this.selectedSubElements.get(h) ?? []) : [];
  }

  clearSubElementSelection(): void {
    const h = this.getSelectedWasmMesh();
    if (h !== undefined) {
      this.selectedSubElements.delete(h);
      this.overlayService.clearSelection(h);
    }
  }

  private onMouseDown(event: MouseEvent): void {
    if (this.selectionLocked) {
      return;
    }
    this.mouseDownPosition = { x: event.clientX, y: event.clientY };
  }

  private onMouseUp(event: MouseEvent): void {
    if (this.selectionLocked || !this.mouseDownPosition) {
      return;
    }
    const dx = event.clientX - this.mouseDownPosition.x;
    const dy = event.clientY - this.mouseDownPosition.y;
    if (Math.sqrt(dx * dx + dy * dy) > ObjectSelectionService.MOUSE_DRAG_THRESHOLD) {
      this.ignoreNextClick = true;
    }
    this.mouseDownPosition = null;
  }

  private onMouseClick(event: MouseEvent): void {
    if (this.selectionLocked || this.shouldIgnoreClick()) {
      this.ignoreNextClick = false;
      return;
    }

    this.updateMouseCoordinates(event);

    const camera = this.sceneCoreService.camera as THREE.PerspectiveCamera;
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const proj = new Float32Array(camera.projectionMatrix.elements);
    const view = new Float32Array(camera.matrixWorldInverse.elements);

    let wasmResult = 0;
    try {
      wasmResult = this.wasmLoaderService.pickObject(this.mouse.x, -this.mouse.y, proj, view);
    } catch {
      /* wasm not ready */
    }

    if (wasmResult > 0) {
      const wasmHandle = wasmResult - 1; // convert to 0-based
      if (event.shiftKey && this.selectedWasmMesh() === wasmHandle) {
        this.clearWasmMesh();
      } else {
        this.selectWasmMesh(wasmHandle);
      }
      return;
    }

    this.clearWasmMesh();
  }

  private onMouseRightClick(event: MouseEvent): void {
    if (this.selectionLocked) {
      return;
    }
    event.preventDefault();
    this.contextMenuService.closeAll();

    if (this.selectedWasmMesh() === undefined) {
      return;
    }
  }

  setTransformMode(mode: TransformMode): void {
    this.activeMode = mode;
    if (mode === 'cursor') {
      this.detachTransformControls();
    } else if (this.transformControls) {
      this.transformControls.setMode(mode);
      // const selected = this.getSelectedObjects();
      // if (selected.length > 0 && !this.primaryObject) {
      //   this.attachTransformControls(selected[0]);
      // }
    }
  }

  isSelectionLocked(): boolean {
    return this.selectionLocked;
  }

  setSelectionLocked(locked: boolean): void {
    this.selectionLocked = locked;
  }

  selectAllMeshes(): void {
    if (this.selectionLocked) {
      return;
    }
    const all = this.findAllUserMeshes();
    if (all.length > 0) {
      // this.setSelectedObjects(all);
      this.updateTransformControls();
    }
  }

  getLastSelectedObjects(): THREE.Object3D[] {
    return this.lastSelectedObjects.value;
  }
  getLastSelectedObject(): THREE.Object3D | null {
    const objs = this.getLastSelectedObjects();
    return objs.length > 0 ? objs[0] : null;
  }

  setLastSelectedObjects(objs: THREE.Object3D[]): void {
    this.lastSelectedObjects.next(objs);
  }

  get selectedGroupName(): string {
    return this.lastSelectedGroupName;
  }

  getMaterialRequiredAttributes(obj: THREE.Mesh): void {
    let root: any = obj;
    while (root?.parent) {
      root = root.parent;
    }
    this.lastSelectedGroupName = root?.name || obj?.name || null;
  }

  // ─── Internal helpers ─────────────────────────────────────────────────────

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
    if (!helper) {
      return;
    }
    helper.userData['isUserAsset'] = false;
    let depth = 0;
    const orig = helper.updateMatrixWorld.bind(helper);
    helper.updateMatrixWorld = (force?: boolean): void => {
      depth++;
      try {
        if (depth > ObjectSelectionService.MAX_RECURSION_DEPTH) {
          return;
        }
        orig(force);
      } finally {
        depth--;
      }
    };
  }

  private setupEventListeners(): void {
    const el = this.sceneCoreService.renderer.domElement;

    const onTransformChange = (): void => {
      this.handleTransformChange();
      this.sceneCoreService.render();
    };
    const onDraggingChanged = (e: any): void => this.handleDraggingChanged(e);
    const onMouseDown = (e: MouseEvent): void => this.onMouseDown(e);
    const onMouseUp = (e: MouseEvent): void => this.onMouseUp(e);
    const onClick = (e: MouseEvent): void => this.onMouseClick(e);
    const onCtxMenu = (e: MouseEvent): void => this.onMouseRightClick(e);

    this.transformControls.addEventListener('change', onTransformChange);
    this.transformControls.addEventListener('dragging-changed', onDraggingChanged);
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('mouseup', onMouseUp);
    el.addEventListener('click', onClick);
    el.addEventListener('contextmenu', onCtxMenu);

    this.addDisposable(() => {
      this.transformControls.removeEventListener('change', onTransformChange);
      this.transformControls.removeEventListener('dragging-changed', onDraggingChanged);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('mouseup', onMouseUp);
      el.removeEventListener('click', onClick);
      el.removeEventListener('contextmenu', onCtxMenu);
    });
  }

  private setupRxJSSubscriptions(): void {
    const debounced = this.createDebouncedSubject<boolean>(ObjectSelectionService.DEBOUNCE_TIME);
    debounced.subscribe((dragging) => {
      if (!dragging) {
        this.lockSelection = false;
      }
    });
    this.draggingChangedSubject.pipe(takeUntil(this.destroy$)).subscribe((d) => debounced.next(d));
  }

  private handleDraggingChanged(event: any): void {
    const { value } = event as { value: boolean };
    this.isDragging = value;
    if (value) {
      this.lockSelection = true;
      // this.storeOriginalTransforms();
    }
    this.draggingChangedSubject.next(this.isDragging);
    this.cameraControlsService.controls.enabled = !value;
  }

  private handleTransformChange(): void {
    if (!this.primaryObject || !this.isDragging) {
      return;
    }
    // const selectedObjects = this.getSelectedObjects();
    // if (selectedObjects.length <= 1) {
    //   this.sceneCoreService.render();
    //   return;
    // }
    const primaryOriginal = this.originalTransforms.get(this.primaryObject.uuid);
    if (!primaryOriginal) {
      return;
    }
    // this.applyTransformToSelection(selectedObjects, primaryOriginal);
  }

  private applyTransformToSelection(objects: THREE.Object3D[], primaryOriginal: OriginalTransform): void {
    const dp = new THREE.Vector3().subVectors(this.primaryObject!.position, primaryOriginal.position);
    const dr = new THREE.Euler(
      this.primaryObject!.rotation.x - primaryOriginal.rotation.x,
      this.primaryObject!.rotation.y - primaryOriginal.rotation.y,
      this.primaryObject!.rotation.z - primaryOriginal.rotation.z,
    );
    const ds = new THREE.Vector3(
      this.primaryObject!.scale.x / primaryOriginal.scale.x,
      this.primaryObject!.scale.y / primaryOriginal.scale.y,
      this.primaryObject!.scale.z / primaryOriginal.scale.z,
    );
    const mode = this.transformControls.mode;
    objects.forEach((obj) => {
      if (obj.uuid === this.primaryObject!.uuid) {
        return;
      }
      const orig = this.originalTransforms.get(obj.uuid);
      if (!orig) {
        return;
      }
      this.applyTransformToObject(obj, orig, mode, dp, dr, ds);
    });
  }

  private applyTransformToObject(
    obj: THREE.Object3D,
    orig: OriginalTransform,
    mode: string,
    dp: THREE.Vector3,
    dr: THREE.Euler,
    ds: THREE.Vector3,
  ): void {
    switch (mode) {
      case 'translate':
        obj.position.copy(orig.position).add(dp);
        break;
      case 'rotate':
        obj.rotation.set(orig.rotation.x + dr.x, orig.rotation.y + dr.y, orig.rotation.z + dr.z);
        break;
      case 'scale':
        obj.scale.set(orig.scale.x * ds.x, orig.scale.y * ds.y, orig.scale.z * ds.z);
        break;
    }
  }

  private shouldIgnoreClick(): boolean {
    return this.isDragging || this.lockSelection || this.ignoreNextClick;
  }

  private updateMouseCoordinates(event: MouseEvent): void {
    const rect = this.sceneCoreService.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private findSelectableObject(intersects: THREE.Intersection[]): THREE.Intersection | undefined {
    return intersects.find(({ object: obj }) => {
      if (!obj.visible) {
        return false;
      }
      if (obj.type === 'Line' && obj.parent?.type === 'DirectionalLightHelper') {
        return obj.parent.visible;
      }
      if (obj.type === 'DirectionalLightHelper') {
        return true;
      }
      if (obj instanceof THREE.Light) {
        return true;
      }
      if (obj.type === 'Mesh') {
        if (obj.userData['isUserAsset'] === true) {
          return true;
        }
        let cur: THREE.Object3D | null = obj;
        while (cur) {
          if (cur.userData['isUserAsset'] === true) {
            return cur.visible;
          }
          cur = cur.parent;
        }
      }
      return false;
    });
  }

  private updateTransformControls(): void {
    if (this.activeMode === 'cursor') {
      this.detachTransformControls();
      return;
    }
    if (this.selectedWasmMesh() !== undefined) {
      // this.attachTransformControls(selected[0]);
    } else {
      this.detachTransformControls();
    }
  }

  private attachTransformControls(obj: THREE.Object3D): void {
    let target = obj;
    if (obj.type === 'DirectionalLightHelper') {
      target = (obj as THREE.DirectionalLightHelper).light;
    }
    this.primaryObject = target;
    this.transformControls.attach(target);
    const helper = this.transformControls.getHelper();
    if (helper && !this.sceneCoreService.scene.children.includes(helper)) {
      this.sceneCoreService.scene.add(helper);
    }
    this.storeOriginalTransform(target);
    this.transformControls.showX = true;
    this.transformControls.showY = true;
    this.transformControls.showZ = true;
    this.transformControls.enabled = true;
  }

  private detachTransformControls(): void {
    this.primaryObject = null;
    try {
      this.transformControls.detach();
    } catch {
      /* ignore */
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

  private resetObjectTransform(object: THREE.Object3D, mode: TransformMode): void {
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

  private deleteSelectedObjects(): void {
    // const selected = this.getSelectedObjects();
    // const { objectsToDelete, modelsToDeleteFromDB, parentModelsToCheck } = this.categorizeObjectsForDeletion(selected);
    //
    // this.clearSelection();
    // this.removeAndDisposeObjects(objectsToDelete);
    // this.cleanupEmptyParentModels(parentModelsToCheck, modelsToDeleteFromDB);
    //
    // this.sceneTreeUpdateRequested.emit();
    // this.objectsDeleted.emit([...new Set(modelsToDeleteFromDB)]);
    this.sceneCoreService.render();
  }

  private categorizeObjectsForDeletion(selectedObjects: THREE.Object3D[]) {
    const objectsToDelete: THREE.Object3D[] = [];
    const modelsToDeleteFromDB: string[] = [];
    const parentModelsToCheck = new Set<THREE.Object3D>();

    selectedObjects.forEach((obj) => {
      if (obj.userData['isUserAsset']) {
        obj.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            objectsToDelete.push(c);
          }
        });
        objectsToDelete.push(obj);
        modelsToDeleteFromDB.push(obj.name);
      } else if (obj instanceof THREE.Mesh) {
        objectsToDelete.push(obj);
        let cur: THREE.Object3D | null = obj.parent;
        while (cur && cur.type !== 'Scene') {
          if (cur.userData['isUserAsset']) {
            parentModelsToCheck.add(cur);
            modelsToDeleteFromDB.push(cur.name);
            break;
          }
          cur = cur.parent;
        }
      } else if (obj instanceof THREE.Light) {
        objectsToDelete.push(obj);
        if (obj.name) {
          modelsToDeleteFromDB.push(obj.name);
        }
      }
    });

    return { objectsToDelete, modelsToDeleteFromDB, parentModelsToCheck };
  }

  private removeAndDisposeObjects(objects: THREE.Object3D[]): void {
    objects.forEach((obj) => {
      if (obj instanceof THREE.Mesh) {
        this.disposeMesh(obj);
      } else if (obj instanceof THREE.Light) {
        obj.parent?.remove(obj);
        this.disposeObject3D(obj);
      } else if (obj.userData['isUserAsset'] && obj.parent) {
        obj.parent.remove(obj);
        this.disposeObject3D(obj);
      }
    });
  }

  private cleanupEmptyParentModels(parentModelsToCheck: Set<THREE.Object3D>, modelsToDeleteFromDB: string[]): void {
    parentModelsToCheck.forEach((parent) => {
      let hasMeshes = false;
      parent.traverse((c) => {
        if (c instanceof THREE.Mesh) {
          hasMeshes = true;
        }
      });
      if (!hasMeshes && parent.parent) {
        parent.parent.remove(parent);
        this.disposeObject3D(parent);
        if (!modelsToDeleteFromDB.includes(parent.name)) {
          modelsToDeleteFromDB.push(parent.name);
        }
      }
    });
  }

  private calculateTotalMeshCount(objects: THREE.Object3D[]): number {
    let n = 0;
    objects.forEach((obj) => {
      if (obj instanceof THREE.Mesh) {
        n++;
      } else if (obj.userData['isUserAsset']) {
        obj.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            n++;
          }
        });
      }
    });
    return n;
  }

  private createContextMenuItems(meshCount: number): ContextMenuItem[] {
    return [
      {
        label: `Delete Selected (${meshCount})`,
        action: (): void => {
          this.deleteSelectedObjects();
          this.contextMenuService.closeAll();
        },
      },
    ];
  }

  private findAllUserMeshes(): THREE.Object3D[] {
    const result: THREE.Object3D[] = [];
    this.sceneCoreService.scene.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        if (c.userData['isUserAsset'] || c.parent?.userData['isUserAsset']) {
          result.push(c);
        }
      }
    });
    return result;
  }

  override ngOnDestroy(): void {
    this.clearSelection();
    this.lastSelectedObjects.complete();
    this.draggingChangedSubject.complete();
    this.sceneTreeUpdateRequested.complete();
    this.objectsDeleted.complete();
    super.ngOnDestroy();
  }
}
