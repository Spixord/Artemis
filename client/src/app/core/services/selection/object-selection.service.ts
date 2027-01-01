import { computed, EventEmitter, inject, Injectable, signal } from '@angular/core';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { ContextMenuService } from '@services/core/context-menu.service';
import { BehaviorSubject, map, Observable, Subject, takeUntil } from 'rxjs';
import { BaseThreeService } from '@services/core/base-three.service';
import { MousePosition, OriginalTransform } from '@interfaces/object-selection';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { OutlineEffectService } from '@services/selection/outline-effect.service';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';
import { WasmSceneApiService } from '@services/core/wasm/api/wasm-scene-api.service';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';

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
    private isDragging = false;
    private lockSelection = false;
    private ignoreNextClick = false;
    private mouseDownPosition: MousePosition | null = null;
    private primaryObject: THREE.Object3D | null = null;

    private readonly selectedObject = signal<{
        objectHandle: number;
        nodeId: number;
    }>({ objectHandle: NONE, nodeId: NONE });

    readonly hasSelectedObject = computed(() => this.selectedObject().objectHandle !== NONE);

    private selectionLocked = false;
    private lastSelectedGroupName!: string;
    private selectTicket = 0;

    readonly sceneTreeUpdateRequested = new EventEmitter<void>();
    readonly objectsDeleted = new EventEmitter<string[]>();

    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly cameraControlsService = inject(CameraControlsService);
    private readonly contextMenuService = inject(ContextMenuService);
    private readonly overlayService = inject(OverlayService);
    private readonly wasmSceneApiService = inject(WasmSceneApiService);
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);
    private readonly outlineEffectService = inject(OutlineEffectService);
    private readonly viewportExecutionContextService = inject(ViewportExecutionContextService);

    constructor() {
        super();
    }

    initialize(): void {
        this.initializeTransformControls();
        this.setupEventListeners();
        this.setupRxJSSubscriptions();
    }

    getSelectedObject(): number {
        return this.selectedObject().objectHandle;
    }

    getSelectedNodeId(): number {
        return this.selectedObject().nodeId;
    }

    async selectObject(objectHandle: number): Promise<void> {
        if (this.selectionLocked) {
            return;
        }

        const ticket = ++this.selectTicket;

        this.wasmSelectionApiService.setSelectedHandle(objectHandle);
        this.outlineEffectService.setSelectedHandle(objectHandle);

        const nodeId = await this.wasmSceneApiService.getNodeForObject(objectHandle).catch(() => NONE);

        if (ticket === this.selectTicket) {
            this.selectedObject.set({ objectHandle, nodeId });
        }
    }

    async selectObjectForNode(nodeId: number): Promise<void> {
        const ticket = ++this.selectTicket;

        let objectHandle: number = await this.wasmSceneApiService.getObjectForNode(nodeId).catch(() => NONE);

        if (ticket !== this.selectTicket) {
            return;
        }

        if (objectHandle === 0xffffffff) {
            objectHandle = NONE;
        }

        this.selectedObject.set({ objectHandle, nodeId });

        if (objectHandle !== NONE) {
            this.wasmSelectionApiService.setSelectedHandle(objectHandle);
            this.outlineEffectService.setSelectedHandle(objectHandle);
        }
    }

    setOutlineVisible(visible: boolean): void {
        this.outlineEffectService.setVisible(visible);
    }

    /**
     * Deselect the current mesh.
     */
    clearWasmMesh(): void {
        const { objectHandle } = this.selectedObject();
        if (objectHandle !== NONE) {
            this.overlayService.clearSelection(objectHandle);
        }
        this.selectedObject.set({ objectHandle: NONE, nodeId: NONE });
        try {
            this.wasmSelectionApiService.setSelectedHandle(NONE);
        } catch {
            /* not ready */
        }
        this.outlineEffectService.setSelectedHandle(NONE);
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
        void this.doObjectPick(event);
    }

    private async doObjectPick(event: MouseEvent): Promise<void> {
        const rect = this.sceneCoreService.renderer.domElement.getBoundingClientRect();
        const pixelX = Math.floor(event.clientX - rect.left);
        const pixelY = Math.floor(event.clientY - rect.top);
        const viewportId = this.viewportExecutionContextService.getViewportId();

        let wasmResult: number = NONE;
        try {
            wasmResult = await this.wasmSelectionApiService.pickObject(viewportId, pixelX, pixelY);
        } catch {
            /* wasm not ready */
        }

        // Guard: selection state may have changed while we were awaiting
        if (this.selectionLocked) {
            return;
        }

        if (wasmResult !== NONE) {
            const { objectHandle } = this.selectedObject();
            if (event.shiftKey && objectHandle === wasmResult) {
                this.clearWasmMesh();
            } else {
                await this.selectObject(wasmResult);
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

        if (this.selectedObject().objectHandle === NONE) {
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
        const viewportId = this.viewportExecutionContextService.getViewportId();

        const { value } = event as { value: boolean };
        this.isDragging = value;
        if (value) {
            this.lockSelection = true;
            // this.storeOriginalTransforms();
        }
        this.draggingChangedSubject.next(this.isDragging);

        const controls = this.cameraControlsService.getControls(viewportId);

        if (controls) {
            controls.enabled = !value;
        }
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
        if (this.selectedObject().objectHandle !== NONE) {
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
