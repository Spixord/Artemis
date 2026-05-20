import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { OverlayService } from './overlay.service';
import { OverlayType } from '@core/domains/modeling/types/overlay-mode.types';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { GraphNode, WasmDataType } from '@core/domains/node-graph/types/node-graph.types';

const ELEM_TYPE_PORT = 2;

@Injectable({ providedIn: 'root' })
export class OverlayControllerService {
    private readonly overlayService = inject(OverlayService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly tapeExecutorService = inject(TapeExecutorService);

    readonly currentType = signal<OverlayType>(OverlayType.FACE);
    private persistedType: OverlayType = OverlayType.FACE;

    private activeObjectHandle: number | null = null;

    constructor() {
        effect(() => {
            const displayNodeId = this.tapeExecutorService.displayNodeId();
            const graph = this.graphCoreService.graph();

            if (graph.type !== 'Modeling' || displayNodeId === null) {
                return;
            }

            const node = graph.nodes.get(displayNodeId);
            if (!node || !isSelectionNode(node)) {
                return;
            }

            const elemTypeInput = node.inputs[ELEM_TYPE_PORT];
            if (!elemTypeInput) {
                return;
            }

            const incomingType = overlayTypeFromInt(elemTypeInput.value as number | null | undefined);
            if (incomingType === null) {
                return;
            }

            if (untracked(() => this.currentType()) === incomingType) {
                return;
            }

            this.currentType.set(incomingType);

            const handle = this.activeObjectHandle;
            if (handle !== null) {
                this.overlayService.setActiveType(handle, incomingType);
            }
        });
    }

    setOverlayType(type: OverlayType): void {
        this.currentType.set(type);
        this.persistedType = type;

        if (this.activeObjectHandle !== null) {
            this.overlayService.setActiveType(this.activeObjectHandle, type);
        }

        const displayNodeId = this.tapeExecutorService.displayNodeId();
        if (displayNodeId === null) {
            return;
        }

        const graph = this.graphCoreService.graph();
        if (graph.type !== 'Modeling') {
            return;
        }

        const node = graph.nodes.get(displayNodeId);
        if (!node || !isSelectionNode(node)) {
            return;
        }

        const elemTypeInput = node.inputs[ELEM_TYPE_PORT];
        if (!elemTypeInput) {
            return;
        }

        const intValue = overlayTypeToInt(type);

        this.graphCoreService.updateNodeInputValue(displayNodeId, elemTypeInput.name, intValue);
        void this.tapeExecutorService.patchAndRun(displayNodeId, ELEM_TYPE_PORT, intValue);
    }

    restorePersistedType(objectHandle: number): void {
        this.activeObjectHandle = objectHandle;
        this.currentType.set(this.persistedType);
        this.overlayService.reregister(objectHandle, this.persistedType);
    }

    clearActiveHandle(): void {
        this.activeObjectHandle = null;
    }
}

function isSelectionNode(node: GraphNode): boolean {
    return node.outputs.some((o) => o.type === WasmDataType.Selection);
}

function overlayTypeToInt(type: OverlayType): number {
    switch (type) {
        case OverlayType.VERTEX:
            return 0;
        case OverlayType.EDGE:
            return 1;
        case OverlayType.FACE:
            return 2;
        default:
            return 2;
    }
}

function overlayTypeFromInt(value: number | null | undefined): OverlayType | null {
    switch (value) {
        case 0:
            return OverlayType.VERTEX;
        case 1:
            return OverlayType.EDGE;
        case 2:
            return OverlayType.FACE;
        default:
            return null;
    }
}
