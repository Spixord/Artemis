import { effect, inject, Injectable, signal } from '@angular/core';
import { OverlayService } from './overlay.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { OverlayType } from '@core/domains/modeling/types/overlay-mode.types';
import { SelectionResult } from '@core/domains/modeling/types/overlay.types';
import {
    ELEM_TO_OVERLAY,
    GraphNodeSelectionService,
} from '@core/domains/node-graph/services/graph-node-selection.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { MODELING_DEF } from '@core/domains/modeling/services/modeling-graph-bootstrap.service';

@Injectable({ providedIn: 'root' })
export class OverlayControllerService {
    private readonly overlayService = inject(OverlayService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly graphNodeSelectionService = inject(GraphNodeSelectionService);
    private readonly graphCoreService = inject(GraphCoreService);

    readonly currentType = signal<OverlayType>(OverlayType.FACE);
    private persistedType: OverlayType = OverlayType.FACE;

    constructor() {
        effect(() => {
            const graph = this.graphCoreService.graph();

            if (graph.type !== 'Modeling') {
                return;
            }

            for (const node of graph.nodes.values()) {
                if (Number(node.nodeDefId) !== MODELING_DEF.SELECTION_GROUP) {
                    continue;
                }

                const inp = node.inputs.find((i) => i.name === 'Element Type');
                if (!inp || inp.connected) {
                    break;
                }

                const elemType = inp.value !== null ? Number(inp.value) : 2;
                const overlayType = ELEM_TO_OVERLAY[elemType] ?? OverlayType.FACE;

                if (overlayType !== this.persistedType) {
                    this.applyOverlayType(overlayType);
                }
                break;
            }
        });
    }

    setOverlayType(type: OverlayType): void {
        this.currentType.set(type);
        this.graphNodeSelectionService.syncElementTypeToGraph(type);
    }

    restorePersistedType(objectHandle: number): void {
        this.currentType.set(this.persistedType);
        this.overlayService.reregister(objectHandle, this.persistedType);
    }

    cycleOverlayType(): void {
        const order = [OverlayType.VERTEX, OverlayType.EDGE, OverlayType.FACE];
        const next = order[(order.indexOf(this.currentType()) + 1) % order.length];
        this.setOverlayType(next);
    }

    async pickElement(pixelX: number, pixelY: number, additive: boolean): Promise<SelectionResult | null> {
        const handle = this.objectSelectionService.getSelectedObject();
        if (handle === undefined) {
            return null;
        }

        if (!this.graphNodeSelectionService.hasActiveSelectionGroup()) {
            return null;
        }

        return this.overlayService.pick(handle, pixelX, pixelY, additive);
    }

    getSelection(objectHandle: number): ReadonlySet<number> {
        return this.overlayService.getSelection(objectHandle);
    }

    clearSelection(): void {
        const h = this.objectSelectionService.getSelectedObject();
        if (h !== undefined) {
            this.overlayService.clearSelection(h);
        }

        this.graphNodeSelectionService
            .clearActiveSelection()
            .catch((err) => console.error('[OverlayController] clearActiveSelection error', err));
    }

    private applyOverlayType(type: OverlayType): void {
        this.persistedType = type;
        this.currentType.set(type);

        const h = this.objectSelectionService.getSelectedObject();
        if (h !== undefined) {
            this.overlayService.setActiveType(h, type);
        }
    }
}
