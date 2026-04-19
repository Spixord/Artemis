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
    ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { provideIcons } from '@ng-icons/core';
import { tablerDragDrop, tablerDragDrop2, tablerListTree, tablerX, tablerZoomReset } from '@ng-icons/tabler-icons';

import { GraphCoreService } from '../../services/graph-core.service';
import { ConnectionCoreService } from '../../services/connection-core.service';
import { InteractionService } from '../../services/interaction.service';
import { SocketPositionService } from '../../services/socket-position.service';
import { ConnectionRendererService } from '../../services/connection-renderer.service';
import { DomainRegistryService } from '../../services/domain-registry.service';
import {
    CategoryState,
    GraphNode,
    InputValueChangeEvent,
    NodeDrillDownEvent,
    NodeDropData,
} from '../../types/node-graph.types';
import { NodeWrapperComponent } from '@core/domains/node-graph/components/node-wrapper/node-wrapper.component';
import { ViewportService } from '@core/domains/node-graph/services/viewport.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-generic-node-editor',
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
    @ViewChild('graphContainer', { static: true })
    graphContainer!: ElementRef<HTMLDivElement>;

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

    containerSize = { width: 1000, height: 600 };
    categories: CategoryState[] = [];
    allCategoriesExpanded = false;

    private resizeObserver?: ResizeObserver;
    private animationFrameId?: number;

    private isPanning = false;
    private panStartX = 0;
    private panStartY = 0;

    private draggingNodeId: number | null = null;
    private dragStartWorldPos: { x: number; y: number } | null = null;
    private dragStartMouseWorld: { x: number; y: number } | null = null;
    private needsSocketAnchorRefresh = true;

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly zone = inject(NgZone);
    private readonly viewportService = inject(ViewportService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly connectionCoreService = inject(ConnectionCoreService);
    private readonly interactionService = inject(InteractionService);
    private readonly socketPositionService = inject(SocketPositionService);
    private readonly connectionRendererService = inject(ConnectionRendererService);
    private readonly domainRegistryService = inject(DomainRegistryService);

    readonly viewport = this.viewportService.viewport;
    readonly interaction = this.interactionService.state;
    readonly graph = this.graphCoreService.graph;

    readonly graphNodes = computed(() => Array.from(this.graph()?.nodes.values() ?? []));
    readonly connections = computed(() => Array.from(this.graph()?.connections.values() ?? []));

    constructor() {
        effect(() => {
            this.graph();
            this.needsSocketAnchorRefresh = true;
            this.requestPathRefresh();
        });
    }

    ngOnInit(): void {
        this.updateContainerSize();
        this.setupResizeObserver();
    }

    ngAfterViewInit(): void {
        this.zone.runOutsideAngular(() => {
            window.addEventListener('pointermove', this.onWindowPointerMove, { passive: false });
            window.addEventListener('pointerup', this.onWindowPointerUp);
        });

        this.needsSocketAnchorRefresh = true;
        this.requestPathRefresh();
    }

    getConnectionPath(connectionId: number): string {
        return this.connectionRendererService.getPath(connectionId);
    }

    getConnectionColor(type: string): string {
        return this.domainRegistryService.getSocketColorMap().get(type) || '#6b7280';
    }

    onCanvasMouseDown(event: MouseEvent): void {
        if (event.button === 1) {
            event.preventDefault();
            event.stopPropagation();
            this.isPanning = true;
            this.panStartX = event.clientX;
            this.panStartY = event.clientY;
            this.graphContainer.nativeElement.style.cursor = 'grabbing';
            this.interactionService.startPanning();
            return;
        }

        if (event.button === 0) {
            const target = event.target as HTMLElement;
            if (target === this.graphContainer.nativeElement || target.tagName === 'svg' || target.tagName === 'path') {
                this.graphCoreService.selectNode(0, false);
            }
        }
    }

    onCanvasMouseMove(event: MouseEvent): void {
        const interaction = this.interactionService.current;

        if (interaction.isConnecting && interaction.connectionStart) {
            const rect = this.graphContainer.nativeElement.getBoundingClientRect();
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

            if (startPos) {
                const worldEnd = this.viewportService.screenToWorld(
                    event.clientX - rect.left,
                    event.clientY - rect.top,
                );
                const path = this.connectionRendererService.calculateBezierPath(startPos, worldEnd);

                this.interactionService.updateConnectionPreview({
                    path,
                    color: this.getConnectionColor(interaction.connectionStart.socketType),
                });

                this.cdr.detectChanges();
            }
        }
    }

    onCanvasMouseUp(event: MouseEvent): void {
        if (this.interactionService.current.isConnecting && event.button === 0) {
            const target = event.target as HTMLElement;
            if (target === this.graphContainer.nativeElement || target.tagName === 'svg') {
                this.interactionService.cancelConnection();
            }
        }
    }

    onCanvasContextMenu(event: MouseEvent): void {
        event.preventDefault();
    }

    onWheel(event: WheelEvent): void {
        if (event.shiftKey) {
            event.preventDefault();

            const zoomDirection = event.deltaY > 0 ? -1 : 1;
            const factor = 1 + zoomDirection * 0.1;

            this.viewportService.zoom(factor);

            this.needsSocketAnchorRefresh = true;
            this.requestPathRefresh();
        }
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

        const rect = this.graphContainer.nativeElement.getBoundingClientRect();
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

    onNodePointerDown(event: PointerEvent, node: GraphNode): void {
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

        const rect = this.graphContainer.nativeElement.getBoundingClientRect();
        this.dragStartMouseWorld = this.viewportService.screenToWorld(
            event.clientX - rect.left,
            event.clientY - rect.top,
        );

        this.graphCoreService.selectNode(node.nodeId);
    }

    onNodeSelect(nodeId: number): void {
        this.graphCoreService.selectNode(nodeId);
    }

    onNodeDblClick(nodeId: number): void {
        const node = this.graphNodes().find((n) => n.nodeId === nodeId);
        if (!node) {
            return;
        }
        this.nodeDrillDown.emit({ nodeUuid: node.uuid, nodeId: node.nodeId, nodeLabel: node.name });
    }

    onNodeDelete(nodeId: number): void {
        this.connections()
            .filter((conn) => conn.fromNodeId === nodeId || conn.toNodeId === nodeId)
            .forEach((conn) => this.connectionCoreService.removeConnection(conn.connectionId));

        this.graphCoreService.removeNode(nodeId);
        this.needsSocketAnchorRefresh = true;
        this.requestPathRefresh();
    }

    // Runs outside Angular zone for performance
    private onWindowPointerMove = (event: PointerEvent): void => {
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
            const rect = this.graphContainer.nativeElement.getBoundingClientRect();
            const currentWorld = this.viewportService.screenToWorld(
                event.clientX - rect.left,
                event.clientY - rect.top,
            );

            const newPosition = {
                x: this.dragStartWorldPos.x + (currentWorld.x - this.dragStartMouseWorld.x),
                y: this.dragStartWorldPos.y + (currentWorld.y - this.dragStartMouseWorld.y),
            };

            this.zone.run(() => {
                this.graphCoreService.updateNodePosition(this.draggingNodeId!, newPosition);
                this.rebuildConnectionPaths();
                this.cdr.detectChanges();
            });
        }
    };

    private onWindowPointerUp = (event: PointerEvent): void => {
        if (this.isPanning) {
            this.zone.run(() => {
                this.isPanning = false;
                this.graphContainer.nativeElement.style.cursor = 'default';
                this.interactionService.stopPanning();
            });
        }

        if (this.draggingNodeId) {
            this.draggingNodeId = null;
            this.dragStartWorldPos = null;
            this.dragStartMouseWorld = null;
            this.zone.run((): void => {
                this.needsSocketAnchorRefresh = true;
                this.requestPathRefresh();
            });
        }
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
            this.connectionCoreService.addConnection(
                interaction.connectionStart.nodeId,
                interaction.connectionStart.socketId,
                event.nodeId,
                event.socketId,
            );
        }
        this.interactionService.finishConnection();
    }

    onSocketMouseEnter(_event: any): void {}

    onSocketMouseLeave(_event: any): void {
        if (this.interactionService.current.isConnecting) {
            this.interactionService.updateConnectionPreview(null);
        }
    }

    onConnectionClick(event: MouseEvent, connectionId: number): void {
        event.stopPropagation();

        const rect = this.graphContainer.nativeElement.getBoundingClientRect();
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
        this.graphCoreService.updateNodeInputValue(event.nodeId, event.inputName, event.value);
        this.inputValueChange.emit(event);

        this.needsSocketAnchorRefresh = true;
        this.requestPathRefresh();
    }

    onCustomAction(event: any): void {
        this.customAction.emit(event);
    }

    private rebuildConnectionPaths(): void {
        const nodesById = new Map(this.graphNodes().map((node) => [node.nodeId, node] as const));

        this.connectionRendererService.updatePaths(this.connections(), (nodeId, socketId, type) => {
            const node = nodesById.get(nodeId);
            if (!node) {
                return null;
            }

            return this.socketPositionService.getSocketWorldPosition(node.position, nodeId, socketId, type);
        });
    }

    private requestPathRefresh(): void {
        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
        }

        this.animationFrameId = requestAnimationFrame(() => {
            if (this.needsSocketAnchorRefresh) {
                this.socketPositionService.refreshSocketAnchors(this.graphContainer.nativeElement);
                this.needsSocketAnchorRefresh = false;
            }

            this.rebuildConnectionPaths();
            this.cdr.detectChanges();
        });
    }

    updateConnectionPaths(): void {
        this.needsSocketAnchorRefresh = true;
        this.requestPathRefresh();
    }

    @HostListener('document:keydown', ['$event'])
    onKeyDown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            this.interactionService.selectConnection(null);
            if (this.interactionService.current.isConnecting) {
                this.interactionService.cancelConnection();
            }
        }
        if (
            (event.key === 'Delete' || event.key === 'Backspace') &&
            this.interactionService.current.selectedConnectionId
        ) {
            this.onConnectionDelete(this.interactionService.current.selectedConnectionId);
            event.preventDefault();
        }
    }

    resetViewport(): void {
        this.viewportService.reset();
        this.needsSocketAnchorRefresh = true;
        this.requestPathRefresh();
    }

    toggleAllCategories(): void {
        this.allCategoriesExpanded = !this.allCategoriesExpanded;
        this.categories.forEach((cat) => (cat.expanded = this.allCategoriesExpanded));
        this.needsSocketAnchorRefresh = true;
        this.requestPathRefresh();
    }

    toggleCategory(name: string): void {
        const cat = this.categories.find((c) => c.name === name);
        if (cat) {
            cat.expanded = !cat.expanded;
            this.needsSocketAnchorRefresh = true;
            this.requestPathRefresh();
        }
    }

    markForCheck(): void {
        this.cdr.markForCheck();
    }

    ngOnDestroy(): void {
        this.resizeObserver?.disconnect();

        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
        }

        window.removeEventListener('pointermove', this.onWindowPointerMove);
        window.removeEventListener('pointerup', this.onWindowPointerUp);
        this.socketPositionService.invalidate();
        this.interactionService.reset();
    }

    private setupResizeObserver(): void {
        if (typeof ResizeObserver === 'undefined') {
            return;
        }

        this.resizeObserver = new ResizeObserver(() => {
            this.updateContainerSize();
            this.needsSocketAnchorRefresh = true;
            this.requestPathRefresh();
        });

        this.resizeObserver.observe(this.graphContainer.nativeElement);
    }

    private updateContainerSize(): void {
        const rect = this.graphContainer.nativeElement.getBoundingClientRect();
        this.containerSize = { width: rect.width, height: rect.height };
    }
}
