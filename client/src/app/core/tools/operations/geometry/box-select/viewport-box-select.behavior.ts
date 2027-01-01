import { inject, Injectable } from '@angular/core';
import { OperationBeginContext, OperationDragContext } from '@core/tools/types/operation.types';

import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { ConnectionCoreService } from '@core/domains/node-graph/services/connection-core.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';
import { BoxRect, BoxSelectBehavior } from '@core/tools/operations/geometry/box-select/box-select.types';
import { NodePosition, NONE } from '@core/domains/node-graph/types/node-graph.types';

@Injectable()
export class ViewportBoxSelectBehavior implements BoxSelectBehavior {
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly tapeExecutorService = inject(TapeExecutorService);
    private readonly connectionCoreService = inject(ConnectionCoreService);
    private readonly objectSelectionService = inject(ObjectSelectionService);

    canExecute(context: OperationBeginContext): boolean {
        return context.surface.kind === 'viewport';
    }

    isAdditive(context: OperationBeginContext): boolean {
        // Preserve the existing 3D selection modifier.
        return context.shiftKey;
    }

    async select(context: OperationDragContext, rect: BoxRect, additive: boolean): Promise<void> {
        const surface = context.surface;

        if (surface.kind !== 'viewport') {
            return;
        }

        if (!(await this.ensureSelectionNode())) {
            return;
        }

        // The gizmo and gesture use CSS pixels.
        // Rust's picker consumes the canvas backing-store coordinates.
        const bounds = surface.canvas.getBoundingClientRect();
        const scaleX = surface.canvas.width / Math.max(bounds.width, 1);
        const scaleY = surface.canvas.height / Math.max(bounds.height, 1);

        this.wasmSelectionApiService.queueBoxSelectPick(
            Math.round(rect.x0 * scaleX),
            Math.round(rect.y0 * scaleY),
            Math.round(rect.x1 * scaleX),
            Math.round(rect.y1 * scaleY),
            additive,
        );

        await surface.render();
    }

    private async ensureSelectionNode(): Promise<boolean> {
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
}
