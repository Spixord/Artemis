import {
    AfterViewInit,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    computed,
    effect,
    ElementRef,
    EventEmitter,
    HostListener,
    inject,
    Input,
    NgZone,
    OnDestroy,
    OnInit,
    Output,
    viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { provideIcons } from '@ng-icons/core';
import { tablerDragDrop, tablerDragDrop2, tablerListTree, tablerX, tablerZoomReset } from '@ng-icons/tabler-icons';

import { ConnectionCoreService } from '../../services/connection-core.service';
import { InteractionService } from '../../services/interaction.service';
import { SocketPositionService } from '../../services/socket-position.service';
import { ConnectionRendererService } from '../../services/connection-renderer.service';
import { DomainRegistryService } from '../../services/domain-registry.service';
import {
    CategoryState,
    InputValueChangeEvent,
    Node,
    NodeDrillDownEvent,
    NodeDropData,
} from '../../types/node-graph.types';
import { NodeWrapperComponent } from '@core/domains/node-graph/components/node-wrapper/node-wrapper.component';
import { ViewportService } from '@core/domains/node-graph/services/viewport.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { ToolOperationSessionService } from '@core/tools/services/tool-operation-session.service';
import { NodeGraphOperationBeginContext, Operation } from '@core/tools/types/operation.types';
import { NodeGraphOperationSurface } from '@core/tools/types/operation-surface.types';
import { isEditableTarget } from '@core/tools/shortcuts/shortcut.utils';
import { ToolRegistryService } from '@core/tools';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-generic-node-editor',
    standalone: true,
    imports: [CommonModule, FormsModule, NodeWrapperComponent],
    providers: [ViewportService],
    viewProviders: [
        provideIcons({
            tablerListTree,
            tablerZoomReset,
            tablerDragDrop,
            tablerDragDrop2,
            tablerX,
        }),
    ],
    templateUrl: './generic-node-editor.component.html',
})
export class GenericNodeEditorComponent implements OnInit, AfterViewInit, OnDestroy {
    readonly graphContainer = viewChild.required<ElementRef<HTMLDivElement>>('graphContainer');
    readonly connectionsCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('connectionsCanvas');

    @Input() sidebarVisible = true;
    @Input() onCanvasDropHandler?: (
        event: DragEvent,
        worldPosition: { x: number; y: number },
        dropData: NodeDropData,
    ) => void;

    @Output() editorClosed = new EventEmitter<void>();
    @Output() customAction = new EventEmitter<{ nodeId: number; actionId: string }>();
    @Output() inputValueChange = new EventEmitter<InputValueChangeEvent>();
    @Output() nodeDrillDown = new EventEmitter<NodeDrillDownEvent>();
    @Output() canvasContextMenu = new EventEmitter<{
        mouseEvent: MouseEvent;
        worldPosition: { x: number; y: number };
    }>();
    @Output() connectionChanged = new EventEmitter<void>();

    containerSize = { width: 1000, height: 600 };
    categories: CategoryState[] = [];
    allCategoriesExpanded = false;

    private resizeObserver?: ResizeObserver;
    private animationFrameId?: number;
    private canvasCtx?: CanvasRenderingContext2D;

    private isPanning = false;
    private panStartX = 0;
    private panStartY = 0;

    private draggingNodeId: number | null = null;
    private dragStartWorldPos: { x: number; y: number } | null = null;
    private dragStartMouseWorld: { x: number; y: number } | null = null;

    private readonly SNAP_DISTANCE_PX = 30;

    private operationInteractionEnabled = true;

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly zone = inject(NgZone);
    private readonly viewportService = inject(ViewportService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly connectionCoreService = inject(ConnectionCoreService);
    private readonly interactionService = inject(InteractionService);
    private readonly socketPositionService = inject(SocketPositionService);
    private readonly connectionRendererService = inject(ConnectionRendererService);
    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly toolOperationSessionService = inject(ToolOperationSessionService, { optional: true });
    private readonly toolRegistryService = inject(ToolRegistryService, { optional: true });

    readonly viewport = this.viewportService.viewport;
    readonly interaction = this.interactionService.state;
    readonly graph = this.graphSessionService.graph;

    readonly graphNodes = computed(() => Array.from(this.graph().nodes.values() ?? []));
    readonly connections = computed(() => Array.from(this.graph().connections.values() ?? []));

    constructor() {
        effect(() => {
            this.viewport();
            this.graphNodes();
            this.connections();
            this.interaction();
            this.socketPositionService.socketAnchors();
            this.scheduleCanvasDraw();
        });
    }

    ngOnInit(): void {
        this.updateContainerSize();
        this.setupResizeObserver();
        this.toolRegistryService?.registerShortcutAction('frame-selection', () => this.frameSelection());
    }

    ngAfterViewInit(): void {
        this.resizeCanvas();
        this.scheduleCanvasDraw();

        this.graphContainer().nativeElement.addEventListener(
            'pointerdown',
            this.onGraphPointerDownCapture,
            true, // Capture phase: execute before node-level handlers.
        );

        window.addEventListener('pointermove', this.onWindowPointerMove, { passive: false });

        window.addEventListener('pointerup', this.onWindowPointerUp);
        window.addEventListener('pointercancel', this.onWindowPointerCancel);
    }

    private scheduleCanvasDraw(): void {
        if (this.animationFrameId) {
            return;
        }

        this.animationFrameId = requestAnimationFrame(() => {
            this.animationFrameId = undefined;
            this.resizeCanvas();
            this.drawConnections();
        });
    }

    private resizeCanvas(): void {
        const canvas = this.connectionsCanvas().nativeElement;
        const rect = this.graphContainer().nativeElement.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;

        canvas.style.width = `${rect.width}px`;
        canvas.style.height = `${rect.height}px`;
        canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        canvas.height = Math.max(1, Math.floor(rect.height * dpr));

        this.canvasCtx = canvas.getContext('2d') ?? undefined;
    }

    private drawConnections(): void {
        this.socketPositionService.refreshSocketAnchors(this.graphContainer().nativeElement);

        const canvas = this.connectionsCanvas().nativeElement;
        const ctx = this.canvasCtx;
        if (!ctx) {
            return;
        }

        const dpr = window.devicePixelRatio || 1;
        const vp = this.viewport();

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.setTransform(dpr * vp.zoom, 0, 0, dpr * vp.zoom, dpr * vp.panX, dpr * vp.panY);
        ctx.lineCap = 'round';

        const nodesById = new Map(this.graphNodes().map((node) => [node.nodeId, node] as const));

        for (const connection of this.connections()) {
            const fromNode = nodesById.get(connection.fromNodeId);
            const toNode = nodesById.get(connection.toNodeId);
            if (!fromNode || !toNode) {
                continue;
            }

            const startPos = this.socketPositionService.getSocketWorldPosition(
                fromNode.position,
                connection.fromNodeId,
                connection.fromOutputId,
                'output',
            );

            const endPos = this.socketPositionService.getSocketWorldPosition(
                toNode.position,
                connection.toNodeId,
                connection.toInputId,
                'input',
            );

            if (!startPos || !endPos) {
                continue;
            }

            const path = this.connectionRendererService.calculateBezierPath(startPos, endPos);
            this.strokePath(ctx, path, this.getConnectionColor(connection.type), 3);

            if (this.interaction().selectedConnectionId === connection.connectionId) {
                this.strokePath(ctx, path, this.getConnectionColor(connection.type), 5);
            }
        }

        const preview = this.interaction().connectionPreview;
        if (preview) {
            this.strokePreviewPath(ctx, preview.path, preview.color);
        }
    }

    private strokePath(ctx: CanvasRenderingContext2D, path: string, strokeStyle: string, lineWidth: number): void {
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineWidth / (window.devicePixelRatio || 1) / this.viewport().zoom;
        ctx.stroke(new Path2D(path));
    }

    private strokePreviewPath(ctx: CanvasRenderingContext2D, path: string, strokeStyle: string): void {
        ctx.save();
        ctx.strokeStyle = strokeStyle;
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 3 / (window.devicePixelRatio || 1) / this.viewport().zoom;
        ctx.stroke(new Path2D(path));
        ctx.restore();
    }

    getConnectionPath(connectionId: number): string {
        return this.connectionRendererService.getPath(connectionId);
    }

    getConnectionColor(type: string): string {
        return this.domainRegistryService.getSocketColorMap().get(type) || '#6b7280';
    }

    private getGraphSurfaceId(): string {
        const graph = this.graph();

        return `node-graph:${graph.type}:${graph.id}`;
    }

    private isGraphOperationActive(): boolean {
        return (
            !this.operationInteractionEnabled ||
            (this.toolOperationSessionService?.isActiveForSurface(this.getGraphSurfaceId()) ?? false)
        );
    }

    private createOperationContext(event: PointerEvent): NodeGraphOperationBeginContext {
        const container = this.graphContainer().nativeElement;
        const graph = this.graphSessionService.currentGraph;
        const rect = container.getBoundingClientRect();

        const surface: NodeGraphOperationSurface = {
            kind: 'node-graph',
            id: `node-graph:${graph.type}:${graph.id}`,
            element: container,
            container,
            overlayRoot: container,
            domain: graph.type,
            graphKey: graph.id, // Add this

            getLocalPoint: (clientX, clientY) => {
                const bounds = container.getBoundingClientRect();

                return {
                    x: clientX - bounds.left,
                    y: clientY - bounds.top,
                };
            },

            getSize: () => {
                const bounds = container.getBoundingClientRect();

                return {
                    width: bounds.width,
                    height: bounds.height,
                };
            },

            render: async () => {
                this.scheduleCanvasDraw();
            },

            setInteractionEnabled: (enabled: boolean) => {
                this.operationInteractionEnabled = enabled;
            },
        };

        return {
            surface,
            pointerId: event.pointerId,
            clientX: event.clientX,
            clientY: event.clientY,
            button: event.button,
            shiftKey: event.shiftKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
        };
    }

    onCanvasMouseDown(event: MouseEvent): void {
        if (this.isGraphOperationActive()) {
            return;
        }

        if (event.shiftKey && event.button === 0) {
            event.preventDefault();
            event.stopPropagation();

            this.isPanning = true;
            this.panStartX = event.clientX;
            this.panStartY = event.clientY;
            this.graphContainer().nativeElement.style.cursor = 'grabbing';
            this.interactionService.startPanning();
            return;
        }

        if (event.button !== 0) {
            return;
        }

        const target = event.target;

        if (!(target instanceof HTMLElement)) {
            return;
        }

        // Do not clear the selection when clicking a node or its controls.
        if (
            target.closest(
                '[data-node-id], [data-socket-id], button, input, select, textarea, [contenteditable="true"]',
            )
        ) {
            return;
        }

        // Empty graph background: clear the selection.
        this.graphSessionService.selectNodes([], false);
    }

    onCanvasMouseMove(event: MouseEvent): void {
        if (this.isGraphOperationActive()) {
            return;
        }

        const interaction = this.interactionService.current;

        if (interaction.isConnecting && interaction.connectionStart) {
            const rect = this.graphContainer().nativeElement.getBoundingClientRect();
            const startNode = this.graphNodes().find((n) => n.nodeId === interaction.connectionStart!.nodeId);

            if (!startNode) {
                return;
            }

            const startPos = this.socketPositionService.getSocketWorldPosition(
                startNode.position,
                interaction.connectionStart.nodeId,
                interaction.connectionStart.socketId,
                interaction.connectionStart.type,
            );

            if (!startPos) {
                return;
            }

            const worldEnd = this.viewportService.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);

            const targetType = interaction.connectionStart.type === 'output' ? 'input' : 'output';
            const snapTarget = this.socketPositionService.findClosestSocket(this.graphNodes(), worldEnd, targetType, {
                maxDistancePx: this.SNAP_DISTANCE_PX,
            });

            const endPos = snapTarget?.worldPosition ?? worldEnd;

            this.interactionService.setSnapTarget(snapTarget);
            this.interactionService.updateConnectionPreview({
                path: this.connectionRendererService.calculateBezierPath(startPos, endPos),
                color: this.getConnectionColor(interaction.connectionStart.socketType),
            });
        }
    }

    onCanvasMouseUp(event: MouseEvent): void {
        if (this.isGraphOperationActive()) {
            return;
        }

        if (this.interactionService.current.isConnecting && event.button === 0) {
            const interaction = this.interactionService.current;
            const snapTarget = interaction.snapTarget;

            if (interaction.connectionStart && snapTarget) {
                const connectionId = this.connectionCoreService.addConnection(
                    interaction.connectionStart.nodeId,
                    interaction.connectionStart.socketId,
                    snapTarget.nodeId,
                    snapTarget.socketId,
                );
                if (connectionId !== null) {
                    this.connectionChanged.emit();
                }
                this.interactionService.finishConnection();
                return;
            }

            const target = event.target as HTMLElement;
            if (target === this.graphContainer().nativeElement || target.tagName === 'CANVAS') {
                this.interactionService.cancelConnection();
            }
        }
    }

    onCanvasContextMenu(event: MouseEvent): void {
        event.preventDefault();
        event.stopPropagation();

        const rect = this.graphContainer().nativeElement.getBoundingClientRect();
        const worldPosition = this.viewportService.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);

        this.canvasContextMenu.emit({
            mouseEvent: event,
            worldPosition,
        });
    }

    onCanvasDragOver(event: DragEvent): void {
        event.preventDefault();
        event.dataTransfer!.dropEffect = 'copy';
    }

    onCanvasDrop(event: DragEvent): void {
        event.preventDefault();
        if (!this.onCanvasDropHandler) {
            return;
        }

        const rect = this.graphContainer().nativeElement.getBoundingClientRect();
        const worldPos = this.viewportService.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);
        const dropDataStr = event.dataTransfer?.getData('application/node-def');
        if (!dropDataStr) {
            return;
        }

        try {
            this.onCanvasDropHandler(event, worldPos, JSON.parse(dropDataStr));
        } catch (e) {
            console.error('Failed to parse drop data:', e);
        }
    }

    private onGraphPointerDownCapture = (event: PointerEvent): void => {
        if (event.button !== 0 || !this.toolOperationSessionService) {
            return;
        }

        const target = event.target;

        if (
            target instanceof Element &&
            target.closest('button, input, select, textarea, [data-socket-id], [data-no-operation]')
        ) {
            return;
        }

        // Do not start another operation while this graph's operation
        // already owns pointer interaction.
        if (this.isGraphOperationActive()) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }

        this.toolOperationSessionService.pointerDown(this.createOperationContext(event));

        // Only suppress ordinary graph behavior if an operation actually
        // started on this surface.
        if (this.isGraphOperationActive()) {
            event.preventDefault();
            event.stopPropagation();
        }
    };

    onWheel(event: WheelEvent): void {
        if (event.shiftKey) {
            event.preventDefault();

            const zoomDirection = event.deltaY > 0 ? -1 : 1;
            const factor = 1 + zoomDirection * 0.1;

            this.viewportService.zoom(factor);
        }
    }

    onNodePointerDown(event: PointerEvent, node: Node): void {
        if (this.isGraphOperationActive()) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }

        if (event.button !== 0) {
            return;
        }

        const target = event.target as HTMLElement;
        if (target.closest('[data-socket-id]')) {
            return;
        }

        const isInteractive = !!target.closest('button, input, select, textarea, [data-socket-id], [data-no-drag]');
        if (isInteractive) {
            return;
        }

        event.stopPropagation();

        this.draggingNodeId = node.nodeId;
        this.dragStartWorldPos = { ...node.position };

        const rect = this.graphContainer().nativeElement.getBoundingClientRect();
        this.dragStartMouseWorld = this.viewportService.screenToWorld(
            event.clientX - rect.left,
            event.clientY - rect.top,
        );

        this.graphSessionService.selectNode(node.nodeId);
    }

    onNodeSelect(nodeId: number): void {
        this.graphSessionService.selectNode(nodeId);
    }

    onNodeDblClick(nodeId: number): void {
        const node = this.graphNodes().find((n) => n.nodeId === nodeId);
        if (!node) {
            return;
        }

        if (node.category === 'nodegraph') {
            if (this.graphSessionService.enterSubgraph(nodeId)) {
                this.viewportService.reset();
            }
            return;
        }

        const currentDomain = this.domainRegistryService.currentDomain();
        if (currentDomain !== 'Geometry') {
            return;
        }

        this.nodeDrillDown.emit({
            nodeUuid: node.uuid,
            nodeId: node.nodeId,
            nodeLabel: node.name,
        });
    }

    onNodeDelete(nodeId: number): void {
        this.connections()
            .filter((conn) => conn.fromNodeId === nodeId || conn.toNodeId === nodeId)
            .forEach((conn) => this.connectionCoreService.removeConnection(conn.connectionId));

        this.graphSessionService.removeNode(nodeId);
    }

    // Runs outside Angular zone for performance
    private onWindowPointerMove = (event: PointerEvent): void => {
        if (this.isGraphOperationActive()) {
            this.toolOperationSessionService?.pointerMove(this.createOperationContext(event));
            return;
        }

        if (this.isPanning) {
            event.preventDefault();
            const deltaX = event.clientX - this.panStartX;
            const deltaY = event.clientY - this.panStartY;
            this.panStartX = event.clientX;
            this.panStartY = event.clientY;

            this.zone.run(() => {
                this.viewportService.pan(deltaX, deltaY);
            });
            return;
        }

        if (this.draggingNodeId && this.dragStartWorldPos && this.dragStartMouseWorld) {
            const rect = this.graphContainer().nativeElement.getBoundingClientRect();
            const currentWorld = this.viewportService.screenToWorld(
                event.clientX - rect.left,
                event.clientY - rect.top,
            );

            const newPosition = {
                x: this.dragStartWorldPos.x + (currentWorld.x - this.dragStartMouseWorld.x),
                y: this.dragStartWorldPos.y + (currentWorld.y - this.dragStartMouseWorld.y),
            };

            this.graphSessionService.updateNodePosition(this.draggingNodeId, newPosition);
            this.scheduleCanvasDraw();
        }
    };

    private onWindowPointerUp = (event: PointerEvent): void => {
        if (this.isGraphOperationActive()) {
            const service = this.toolOperationSessionService;

            if (service) {
                void service.pointerUp(this.createOperationContext(event)).catch((error: unknown) => {
                    console.error('Failed to complete node graph tool operation:', error);
                });
            }

            this.scheduleCanvasDraw();
            return;
        }

        if (this.isPanning) {
            this.zone.run(() => {
                this.isPanning = false;
                this.graphContainer().nativeElement.style.cursor = 'default';
                this.interactionService.stopPanning();
            });
        }

        this.draggingNodeId = null;
        this.dragStartWorldPos = null;
        this.dragStartMouseWorld = null;
        this.scheduleCanvasDraw();
    };

    private onWindowPointerCancel = (_event: PointerEvent): void => {
        if (this.isGraphOperationActive()) {
            this.toolOperationSessionService?.cancelActiveForSurface(this.getGraphSurfaceId());
        }

        if (this.isPanning) {
            this.zone.run(() => {
                this.isPanning = false;
                this.graphContainer().nativeElement.style.cursor = 'default';
                this.interactionService.stopPanning();
            });
        }

        this.draggingNodeId = null;
        this.dragStartWorldPos = null;
        this.dragStartMouseWorld = null;

        this.scheduleCanvasDraw();
    };

    onSocketMouseDown(event: any): void {
        if (event.type === 'disconnect' && event.connectionId) {
            const connection = this.connections().find((conn) => conn.connectionId === event.connectionId);
            if (connection) {
                this.connectionCoreService.removeConnection(event.connectionId);
                this.interactionService.startConnection({
                    nodeId: connection.fromNodeId,
                    socketId: connection.fromOutputId,
                    socketType: connection.type,
                    type: 'output',
                });
            }
            return;
        }

        if (!event.socketPos) {
            return;
        }

        this.interactionService.startConnection({
            nodeId: event.nodeId,
            socketId: event.socketId,
            socketType: event.socketType,
            type: event.type,
        });
    }

    onSocketMouseUp(event: any): void {
        const interaction = this.interactionService.current;
        if (
            interaction.isConnecting &&
            interaction.connectionStart &&
            event.type !== interaction.connectionStart.type
        ) {
            const connectionId = this.connectionCoreService.addConnection(
                interaction.connectionStart.nodeId,
                interaction.connectionStart.socketId,
                event.nodeId,
                event.socketId,
            );
            if (connectionId !== null) {
                this.connectionChanged.emit();
            }
        }
        this.interactionService.finishConnection();
    }

    onSocketMouseEnter(_event: any): void {}

    onSocketMouseLeave(_event: any): void {}

    onConnectionClick(event: MouseEvent, connectionId: number): void {
        event.stopPropagation();

        const rect = this.graphContainer().nativeElement.getBoundingClientRect();
        const vp = this.viewportService.current;
        const clickX = (event.clientX - rect.left - vp.panX) / vp.zoom;
        const clickY = (event.clientY - rect.top - vp.panY) / vp.zoom;

        const connection = this.connections().find((conn) => conn.connectionId === connectionId);
        if (!connection) {
            return;
        }

        const fromNode = this.graphNodes().find((n) => n.nodeId === connection.fromNodeId);
        const toNode = this.graphNodes().find((n) => n.nodeId === connection.toNodeId);

        if (!fromNode || !toNode) {
            return;
        }

        const startPos = this.socketPositionService.getSocketWorldPosition(
            fromNode.position,
            connection.fromNodeId,
            connection.fromOutputId,
            'output',
        );

        const endPos = this.socketPositionService.getSocketWorldPosition(
            toNode.position,
            connection.toNodeId,
            connection.toInputId,
            'input',
        );

        if (startPos && endPos && this.connectionRendererService.isPointNearBezier(clickX, clickY, startPos, endPos)) {
            const current = this.interactionService.current.selectedConnectionId;
            this.interactionService.selectConnection(current === connectionId ? null : connectionId);
        }
    }

    onConnectionDelete(connectionId: number): void {
        this.connectionCoreService.removeConnection(connectionId);
        this.interactionService.selectConnection(null);
    }

    onInputValueChange(event: any): void {
        this.graphSessionService.updateNodeInputValue(event.nodeId, event.inputName, event.value);
        this.inputValueChange.emit(event);
    }

    onCustomAction(event: any): void {
        this.customAction.emit(event);
    }

    @HostListener('document:keydown', ['$event'])
    onKeyDown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            this.interactionService.selectConnection(null);
            if (this.interactionService.current.isConnecting) {
                this.interactionService.cancelConnection();
            }
            return;
        }

        if (isEditableTarget(event.target)) {
            return;
        }

        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'g' && !event.repeat) {
            event.preventDefault();
            if (!this.isGraphOperationActive() && this.graphSessionService.groupSelectedIntoSubgraph()) {
                this.connectionChanged.emit();
            }
            return;
        }

        const connectionId = this.interactionService.current.selectedConnectionId;
        if ((event.key === 'Delete' || event.key === 'Backspace') && connectionId) {
            this.onConnectionDelete(connectionId);
            event.preventDefault();
        }
    }

    resetViewport(): void {
        this.viewportService.reset();
    }

    private frameSelection(): void {
        const selected = this.graph().selectedNodes;

        if (selected.size === 0) {
            return;
        }

        const container = this.graphContainer().nativeElement;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;

        for (const node of this.graphNodes()) {
            if (!selected.has(node.nodeId)) {
                continue;
            }

            const el = container.querySelector<HTMLElement>(`artemis-node-wrapper[data-node-id="${node.nodeId}"]`);

            x0 = Math.min(x0, node.position.x);
            y0 = Math.min(y0, node.position.y);
            x1 = Math.max(x1, node.position.x + (el?.offsetWidth ?? 200));
            y1 = Math.max(y1, node.position.y + (el?.offsetHeight ?? 100));
        }

        this.viewportService.frameRect(x0, y0, x1, y1, container.clientWidth, container.clientHeight);
    }

    toggleAllCategories(): void {
        this.allCategoriesExpanded = !this.allCategoriesExpanded;
        this.categories.forEach((cat) => (cat.expanded = this.allCategoriesExpanded));
    }

    toggleCategory(name: string): void {
        const cat = this.categories.find((c) => c.name === name);
        if (cat) {
            cat.expanded = !cat.expanded;
        }
    }

    markForCheck(): void {
        this.cdr.markForCheck();
    }

    ngOnDestroy(): void {
        this.toolOperationSessionService?.cancelActiveForSurface(this.getGraphSurfaceId());

        this.graphContainer().nativeElement.removeEventListener('pointerdown', this.onGraphPointerDownCapture, true);

        this.resizeObserver?.disconnect();

        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
        }

        window.removeEventListener('pointermove', this.onWindowPointerMove);
        window.removeEventListener('pointerup', this.onWindowPointerUp);
        window.removeEventListener('pointercancel', this.onWindowPointerCancel);

        this.socketPositionService.clear();
        this.interactionService.reset();
    }

    private setupResizeObserver(): void {
        if (typeof ResizeObserver === 'undefined') {
            return;
        }

        this.resizeObserver = new ResizeObserver(() => {
            this.updateContainerSize();
        });

        this.resizeObserver.observe(this.graphContainer().nativeElement);
    }

    private updateContainerSize(): void {
        const rect = this.graphContainer().nativeElement.getBoundingClientRect();
        this.containerSize = { width: rect.width, height: rect.height };
    }
}
