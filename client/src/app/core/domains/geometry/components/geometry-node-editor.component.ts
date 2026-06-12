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
import { Observable, Subject } from 'rxjs';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { tablerBinaryTree, tablerDragDrop, tablerListTree, tablerZoomReset } from '@ng-icons/tabler-icons';
import {
    InputValueChangeEvent,
    NodeDrillDownEvent,
    NodeGraph,
    NONE,
    ViewportState,
} from '@core/domains/node-graph/types/node-graph.types';
import { GraphModelService } from '@core/domains/geometry/services/graph-model.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { NodeDrillDownService } from '@core/domains/node-graph/services/node-drilldown.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { ModelingGraphBootstrapService } from '@core/domains/modeling/services/modeling-graph-bootstrap.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { GraphStatusBarComponent } from '@core/domains/node-graph/components/generic-node/graph-status-bar/graph-status-bar.component';
import { ContextMenuService } from '@services/core/context-menu.service';
import { CommandRegistryService } from '@services/core/command-registry.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-geometry-node-editor',
    standalone: true,
    imports: [CommonModule, NgIcon, GenericNodeEditorComponent, GraphStatusBarComponent],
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
            // lucideBox,
        }),
    ],
    templateUrl: './geometry-node-editor.component.html',
})
export class GeometryNodeEditorComponent implements OnInit, OnDestroy {
    readonly genericEditor = viewChild(GenericNodeEditorComponent);

    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly visibilityService = inject(VisibilityService);
    private readonly graphModelService = inject(GraphModelService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly nodeDrillDownService = inject(NodeDrillDownService);
    private readonly tapeExecutorService = inject(TapeExecutorService);
    private readonly modelingGraphBootstrapService = inject(ModelingGraphBootstrapService);
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly sceneFacadeService = inject(SceneFacadeService);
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

    get currentId(): string | null {
        return this.graphModelService.currentObjectUuid;
    }

    get currentLevelLabel(): string {
        const stack = this.nodeDrillDownService.stack();
        return stack.length > 0 ? stack[stack.length - 1].label : 'Geometry';
    }

    constructor() {
        effect(() => {
            this.graphCoreService.graph();

            this.cdr.markForCheck();
            queueMicrotask(() => {
                this.genericEditor()?.markForCheck?.();
            });
        });
    }

    ngOnInit(): void {
        this.domainRegistryService.switchDomain('Geometry');
        this.graphCoreService.initializeGeometryGraph();
    }

    ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();
        this.nodeDrillDownService.clear();
    }

    get zoomPercent(): number {
        return Math.round((this.viewport?.zoom ?? 1) * 100);
    }

    isVisible$(type: string): Observable<boolean> {
        return this.visibilityService.visibility$(type);
    }

    toggleVisibility(id: string): void {
        this.visibilityService.toggle(id);
    }

    async onNodeDrillDown(event: NodeDrillDownEvent): Promise<void> {
        const currentDomain = this.domainRegistryService.currentDomain();

        this.objectSelectionService.selectObjectForNode(event.nodeId);
        this.objectSelectionService.setSelectionLocked(true);
        this.sceneFacadeService.outlineEffect.setSelectedHandle(NONE);

        if (event.nodeId !== NONE) {
            this.nodeDrillDownService.push({
                label: event.nodeLabel,
                domain: currentDomain,
                nodeId: event.nodeId,
            });
        }

        const opened = await this.modelingGraphBootstrapService.openObjectModelGraph(event.nodeId);

        if (!opened) {
            return;
        }

        this.tapeExecutorService.invalidate();
        this.refreshEditor();
        await this.modeManagerService.setMode(Mode.EDIT);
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
        const currentDomain = this.domainRegistryService.currentDomain();
        const nodeDefId = Number(dropData.nodeDefId);

        if (!nodeDefId) {
            console.warn('[GeometryNodeEditor] Drop data missing nodeDefId', dropData);
            return;
        }

        if (currentDomain === 'Modeling') {
            const objectUuid = this.graphCoreService.currentObjectUuid;
            if (!objectUuid) {
                console.warn('[GeometryNodeEditor] No currentObjectUuid for Modeling drop');
                return;
            }
            const node = this.graphCoreService.createGeometryNode(nodeDefId, worldPosition);
            this.tapeExecutorService.setDisplayNode(node.nodeId);
            await this.tapeExecutorService.execute('topology');
            this.refreshEditor();
            return;
        }

        // Geometry domain drop
        this.graphCoreService.initializeGeometryGraph();
        const node = this.graphCoreService.createGeometryNode(nodeDefId, worldPosition);
        this.tapeExecutorService.setDisplayNode(node.nodeId);
        await this.tapeExecutorService.execute('topology');
        this.refreshEditor();
    };

    onCustomAction(event: { nodeId: number; actionId: string }): void {
        if (event.actionId !== 'toggle-output') {
            return;
        }

        const graph = this.graphCoreService.currentGraph;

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

        this.tapeExecutorService.execute('topology');
        this.refreshEditor();
    }

    async onConnectionChanged(): Promise<void> {
        await this.tapeExecutorService.execute('topology');
        this.refreshEditor();
    }

    async onInputValueChange(event: InputValueChangeEvent): Promise<void> {
        const changed = this.graphCoreService.updateNodeInputValue(event.nodeId, event.inputName, event.value);
        // if (!changed) {
        //   return;
        // }

        const node = this.graphCoreService.currentGraph.nodes.get(event.nodeId);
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
