import {EventEmitter, inject, Injectable, signal} from '@angular/core';
import * as THREE from 'three';
import {TransformControls} from 'three/examples/jsm/controls/TransformControls.js';
import {SceneCoreService} from '@services/scene/scene-core.service';
import {CameraControlsService} from '@services/core/camera-controls.service';
import {ContextMenuService} from '@services/core/context-menu.service';
import {BehaviorSubject, map, Observable, Subject, takeUntil} from 'rxjs';
import {BaseThreeService} from '@services/core/base-three.service';
import {MousePosition, OriginalTransform} from '@interfaces/object-selection';
import {OverlayService} from '@core/domains/modeling/services/overlay/overlay.service';
import {OverlayType} from '@core/domains/modeling/types/overlay.types';
import {WasmLoaderService} from '@services/core/wasm-loader.service';
import {OutlineEffectService} from '@services/selection/outline-effect.service';
import {OverlayControllerService} from '@core/domains/modeling/services/overlay/overlay-controller.service';

export type TransformMode = 'cursor' | 'translate' | 'rotate' | 'scale';

@Injectable({providedIn: 'root'})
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
  private isDragging = false;
  private lockSelection = false;
  private ignoreNextClick = false;
  private mouseDownPosition: MousePosition | null = null;
  private primaryObject: THREE.Object3D | null = null;

  private readonly selectedWasmMesh = signal<{ handle: number; nodeId: number } | undefined>(undefined);

  private selectedSubElements = new Map<number, number[]>(); // wasmHandle -> indices
  private currentSubElementType: OverlayType = OverlayType.FACE;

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

  getSelectedWasmMesh(): number | undefined {
    return this.selectedWasmMesh()?.handle;
  }

  getSelectedNodeId(): number | undefined {
    const id = this.selectedWasmMesh()?.nodeId;
    return id && id > 0 ? id : undefined;
  }

  selectWasmMesh(wasmHandle: number): void {
    if (this.selectionLocked) {
      return;
    }

    const nodeId = (() => {
      try {
        return this.wasmLoaderService.getNodeForMesh(wasmHandle);
      } catch {
        return 0;
      }
    })();

    this.selectedWasmMesh.set({handle: wasmHandle, nodeId});

    this.outlineEffectService.setSelectedHandle(wasmHandle + 1);
    try {
      this.wasmLoaderService.setSelectedHandle(wasmHandle + 1);
    } catch {
      /* not ready */
    }
  }

  selectMeshForNode(nodeId: number): void {
    let meshHandle: number;
    try {
      meshHandle = this.wasmLoaderService.getMeshForNode(nodeId);
    } catch {
      return;
    }
    if (meshHandle === 0xffffffff) {
      return;
    }
    this.selectWasmMesh(meshHandle);
  }

  /**
   * Deselect the current mesh.
   */
  clearWasmMesh(): void {
    const mesh = this.selectedWasmMesh();
    if (mesh === undefined) {
      return;
    }

    this.overlayService.clearSelection(mesh.handle);
    this.selectedSubElements.delete(mesh.handle);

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
    this.mouseDownPosition = {x: event.clientX, y: event.clientY};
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
      if (event.shiftKey && this.selectedWasmMesh()?.handle === wasmHandle) {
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
    const {value} = event as { value: boolean };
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

  private shouldIgnoreClick(): boolean {
    return this.isDragging || this.lockSelection || this.ignoreNextClick;
  }

  private updateMouseCoordinates(event: MouseEvent): void {
    const rect = this.sceneCoreService.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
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
