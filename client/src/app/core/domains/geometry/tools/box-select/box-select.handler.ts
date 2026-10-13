import { inject, Injectable } from '@angular/core';
import { BoxSelectGizmo } from './box-select.gizmo';
import {
    IOperationHandler,
    Operation,
    OperationBeginContext,
    OperationConfig,
    OperationDragContext,
} from '@core/tools/types/operation.types';
import { GizmoUpdateContext } from '@core/tools/types/gizmo.types';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { ConnectionCoreService } from '@core/domains/node-graph/services/connection-core.service';
import { NodePosition, NONE } from '@core/domains/node-graph/types/node-graph.types';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';

export type BoxRect = { x0: number; y0: number; x1: number; y1: number };

export type BoxSelectOperationState = {
    rect: BoxRect | null;
};

@Injectable()
export class BoxSelectOperationHandler implements IOperationHandler<
    OperationConfig,
    BoxSelectOperationState,
    BoxRect | null
> {
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly tapeExecutorService = inject(TapeExecutorService);
    private readonly connectionCoreService = inject(ConnectionCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly objectSelectionService = inject(ObjectSelectionService);

    readonly id = Operation.BOX_SELECT;
    readonly rearmOnComplete = true;

    canExecute(_: OperationBeginContext): boolean {
        return true;
    }

    createState(context: OperationBeginContext): BoxSelectOperationState {
        const p = this.toLocalPoint(context);
        return {
            rect: {
                x0: p.x,
                y0: p.y,
                x1: p.x,
                y1: p.y,
            },
        };
    }

    createGizmo(): BoxSelectGizmo {
        return new BoxSelectGizmo();
    }

    onPointerDown(context: OperationBeginContext, state: BoxSelectOperationState): void {
        const p = this.toLocalPoint(context);
        state.rect = {
            x0: p.x,
            y0: p.y,
            x1: p.x,
            y1: p.y,
        };
    }

    onPointerMove(context: OperationDragContext, state: BoxSelectOperationState): void {
        if (!state.rect) {
            return;
        }

        const p = this.toLocalPoint(context);
        state.rect.x1 = p.x;
        state.rect.y1 = p.y;
    }

    async onPointerUp(context: OperationDragContext, state: BoxSelectOperationState): Promise<BoxRect | null> {
        if (!state.rect || !context.isDragging) {
            return null;
        }

        const r = state.rect;

        const x0 = Math.round(Math.min(r.x0, r.x1));
        const y0 = Math.round(Math.min(r.y0, r.y1));
        const x1 = Math.round(Math.max(r.x0, r.x1));
        const y1 = Math.round(Math.max(r.y0, r.y1));

        if (x1 - x0 < 2 || y1 - y0 < 2) {
            return null;
        }

        const ready = await this.ensureSelectionNode(context);
        if (!ready) {
            return null;
        }

        this.wasmSelectionApiService.queueBoxSelectPick(x0, y0, x1, y1, context.shiftKey);
        void context.render();

        return { x0, y0, x1, y1 };
    }

    private async ensureSelectionNode(context: OperationDragContext): Promise<boolean> {
        const selectedNodeId = this.objectSelectionService.getSelectedNodeId();
        if (selectedNodeId === NONE) {
            return false;
        }

        const objectUuid = this.graphCoreService.getNodeUuidById(selectedNodeId);

        if (!objectUuid) {
            console.error('[BoxSelect] Selected object has no graph UUID', selectedNodeId);
            return false;
        }

        const graph = this.graphCoreService.getGraphForObject('Modeling', objectUuid);

        if (!graph || graph.nodes.size === 0) {
            console.error('[BoxSelect] Modeling graph not found', objectUuid);
            return false;
        }

        const displayNodeId = graph.displayNodeId;

        if (displayNodeId === null || !graph.nodes.has(displayNodeId)) {
            return false;
        }

        const displayNode = graph.nodes.get(displayNodeId)!;
        const selectionLabel = 'Selection Group';

        // When display node is already a SelectionGroup
        const displayNodeDef = this.graphCoreService.getNodeDef(displayNode);
        if (displayNodeDef?.metadata?.label === selectionLabel) {
            return true;
        }

        // Cases 2 & 3 require a Mesh output
        if (!this.graphCoreService.nodeHasOutputType(displayNode, 'Mesh')) {
            return false;
        }

        // Case 2: auto-insert SelectionGroup
        const selDef = this.graphCoreService.findNodeDefByName('Modeling', selectionLabel);
        if (!selDef) {
            console.error('[BoxSelect] SelectionGroup node def not found in schema');
            return false;
        }

        const meshOutput = this.graphCoreService.getFirstOutputOfType(displayNode, 'Mesh')!;
        const offset: NodePosition = {
            x: displayNode.position.x + 220,
            y: displayNode.position.y,
        };

        const newNode = this.graphSessionService.createNode(selDef.id, offset);

        const meshInput = this.graphCoreService.getFirstInputOfType(newNode, 'Mesh');
        if (!meshInput) {
            console.error('[BoxSelect] SelectionGroup has no Mesh input port');
            return false;
        }

        const connId = this.connectionCoreService.addConnection(
            displayNodeId,
            meshOutput.id,
            newNode.nodeId,
            meshInput.id,
        );
        if (connId === null) {
            console.error('[BoxSelect] Failed to wire SelectionGroup');
            return false;
        }

        this.tapeExecutorService.setDisplayNode(newNode.nodeId);
        await this.tapeExecutorService.execute('topology');
        return true;
    }

    getGizmoUpdateContext(context: OperationDragContext, state: BoxSelectOperationState): GizmoUpdateContext | null {
        if (!state.rect) {
            return null;
        }

        const r = state.rect;
        return {
            kind: 'screen-rect',
            x0: r.x0,
            y0: r.y0,
            x1: r.x1,
            y1: r.y1,
            canvasWidth: context.canvas.width,
            canvasHeight: context.canvas.height,
            camera: context.camera,
        };
    }

    cancel(_: OperationBeginContext, __: BoxSelectOperationState): void {
        // no-op
    }

    buildParams(_: OperationConfig): null {
        return null;
    }

    private toLocalPoint(context: OperationBeginContext): { x: number; y: number } {
        const rect = context.canvas.getBoundingClientRect();

        const scaleX = rect.width > 0 ? context.canvas.width / rect.width : 1;
        const scaleY = rect.height > 0 ? context.canvas.height / rect.height : 1;

        const x = (context.clientX - rect.left) * scaleX;
        const y = (context.clientY - rect.top) * scaleY;

        return {
            x: Math.max(0, Math.min(context.canvas.width, x)),
            y: Math.max(0, Math.min(context.canvas.height, y)),
        };
    }
}
