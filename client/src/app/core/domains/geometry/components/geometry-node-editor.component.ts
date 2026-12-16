import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    effect,
    inject,
    OnDestroy,
    OnInit,
    viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { GenericNodeEditorComponent } from '@core/domains/node-graph/components/generic-node-editor/generic-node-editor.component';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { VisibilityService } from '@services/visibility-service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronRight, lucideLayoutGrid, lucideSidebarClose, lucideSidebarOpen } from '@ng-icons/lucide';
import { Subject } from 'rxjs';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { tablerBinaryTree, tablerDragDrop, tablerListTree, tablerZoomReset } from '@ng-icons/tabler-icons';
import {
    InputValueChangeEvent,
    NodeDrillDownEvent,
    NodeGraph,
    NONE,
    ViewportState,
} from '@core/domains/node-graph/types/node-graph.types';
import { NodeDrillDownService } from '@core/domains/node-graph/services/node-drilldown.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { GraphStatusBarComponent } from '@core/domains/node-graph/components/generic-node/graph-status-bar/graph-status-bar.component';
import { ContextMenuService } from '@services/core/context-menu.service';
import { CommandRegistryService } from '@services/core/command-registry.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { NodeGraphBreadcrumbComponent } from '@core/domains/geometry/components/node-graph-breadcrumb.component';
import { ModelingGraphBootstrapService } from '@core/domains/modeling/services/modeling-graph-bootstrap.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-geometry-node-editor',
    standalone: true,
    imports: [CommonModule, NgIcon, GenericNodeEditorComponent, GraphStatusBarComponent, NodeGraphBreadcrumbComponent],
    viewProviders: [
        provideIcons({
            lucideSidebarClose,
            lucideSidebarOpen,
            lucideChevronRight,
            lucideLayoutGrid,
            tablerListTree,
            tablerZoomReset,
            tablerDragDrop,
            tablerBinaryTree,
        }),
    ],
    templateUrl: './geometry-node-editor.component.html',
})
export class GeometryNodeEditorComponent implements OnInit, OnDestroy {
    readonly genericEditor = viewChild(GenericNodeEditorComponent);

    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly visibilityService = inject(VisibilityService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly nodeDrillDownService = inject(NodeDrillDownService);
    private readonly tapeExecutorService = inject(TapeExecutorService);
    private readonly modelingGraphBootstrapService = inject(ModelingGraphBootstrapService);
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly contextMenuService = inject(ContextMenuService);
    private readonly commandRegistryService = inject(CommandRegistryService);

    private readonly cdr = inject(ChangeDetectorRef);
    private destroy$ = new Subject<void>();

    get graph(): NodeGraph | null | undefined {
        return this.genericEditor()?.graph();
    }

    get viewport(): ViewportState | undefined {
        return this.genericEditor()?.viewport();
    }

    get workspace(): any {
        return this.visibilityService.visible.workspace;
    }

    constructor() {
        effect(() => {
            this.graphSessionService.graph();

            this.cdr.markForCheck();
            queueMicrotask(() => {
                this.genericEditor()?.markForCheck?.();
            });
        });
    }

    ngOnInit(): void {
        this.graphSessionService.initializeGeometryGraph();
        this.domainRegistryService.switchDomain('Geometry');
    }

    ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();
        this.nodeDrillDownService.clear();
    }

    get zoomPercent(): number {
        return Math.round((this.viewport?.zoom ?? 1) * 100);
    }

    async onNodeDrillDown(event: NodeDrillDownEvent): Promise<void> {
        if (event.nodeId === NONE) {
            return;
        }

        this.objectSelectionService.setOutlineVisible(false);
        await this.objectSelectionService.selectObjectForNode(event.nodeId);

        await this.modeManagerService.setMode(Mode.EDIT);
        await this.modelingGraphBootstrapService.openObjectModelGraph(Number(event.nodeId));

        this.refreshEditor();
    }

    async navigateToBreadcrumb(index: number): Promise<void> {
        const target = index < 0 ? null : this.nodeDrillDownService.stack()[index];

        if (index >= 0 && !target) {
            return;
        }

        const wasEditMode = this.modeManagerService.isMode(Mode.EDIT);

        const targetInModeling = !!target && (target.kind === 'object' || target.domain === 'Modeling');

        // Only a breadcrumb navigation out of Edit mode can restore
        // the outline. Modeling subgraphs must keep it suppressed.
        const returningToObjectMode = wasEditMode && !targetInModeling;

        if (targetInModeling) {
            this.objectSelectionService.setOutlineVisible(false);
        }

        if (returningToObjectMode) {
            this.objectSelectionService.setSelectionLocked(false);
            await this.modeManagerService.setMode(Mode.OBJECT);
        }

        if (target) {
            this.nodeDrillDownService.popTo(index);
        } else {
            this.nodeDrillDownService.clear();
        }

        if (target?.kind === 'object') {
            await this.objectSelectionService.selectObjectForNode(target.nodeId ?? NONE);
        }

        this.graphSessionService.syncWithDrillDown();
        this.tapeExecutorService.invalidate();

        // Restore only after returning to Object mode through
        // the breadcrumb, never merely because a subgraph was opened.
        if (returningToObjectMode) {
            this.objectSelectionService.setOutlineVisible(true);
        }

        this.refreshEditor();
    }

    onCanvasContextMenu(event: { mouseEvent: MouseEvent; worldPosition: { x: number; y: number } }): void {
        const items = this.commandRegistryService.getAvailableActions('node-graph', event.worldPosition);
        this.contextMenuService.openContextMenu(event.mouseEvent, items, 'Add Node');
    }

    handleCanvasDrop = async (
        event: DragEvent,
        worldPosition: { x: number; y: number },
        dropData: any,
    ): Promise<void> => {
        const nodeDefId = Number(dropData.nodeDefId);

        if (!nodeDefId) {
            console.warn('[GeometryNodeEditor] Drop data missing nodeDefId', dropData);
            return;
        }

        this.graphSessionService.createNode(nodeDefId, worldPosition);

        await this.tapeExecutorService.execute('topology');

        this.refreshEditor();
    };

    async onCustomAction(event: { nodeId: number; actionId: string }): Promise<void> {
        if (event.actionId !== 'toggle-output') {
            return;
        }

        const graph = this.graphSessionService.currentGraph;

        // Radio behaviour: only one MeshOutput active at a time
        for (const node of graph.nodes.values()) {
            if (Number(node.nodeDefId) !== 12) {
                continue;
            }
            const inp = node.inputs.find((i) => i.name === 'Active');
            if (inp && !inp.connected) {
                inp.value = false;
            }
        }

        const target = graph.nodes.get(event.nodeId);
        if (target) {
            const inp = target.inputs.find((i) => i.name === 'Active');
            if (inp && !inp.connected) {
                inp.value = true;
            }
        }

        await this.tapeExecutorService.execute('topology');
        this.refreshEditor();
    }

    async onConnectionChanged(): Promise<void> {
        await this.tapeExecutorService.execute('topology');
        this.refreshEditor();
    }

    async onInputValueChange(event: InputValueChangeEvent): Promise<void> {
        const changed = this.graphSessionService.updateNodeInputValue(event.nodeId, event.inputName, event.value);
        // if (!changed) {
        //   return;
        // }

        const node = this.graphSessionService.currentGraph.nodes.get(event.nodeId);
        const portIndex = node?.inputs.findIndex((i) => i.name === event.inputName) ?? -1;
        if (portIndex < 0) {
            return;
        }

        await this.tapeExecutorService.patchAndRun(event.nodeId, portIndex, event.value);
        this.refreshEditor();
    }

    resetViewport(): void {
        this.genericEditor()?.resetViewport();
    }

    onEditorClosed(): void {}

    private refreshEditor(): void {
        this.cdr.markForCheck();
        setTimeout(() => {
            this.genericEditor()?.markForCheck?.();
        }, 0);
    }
}
