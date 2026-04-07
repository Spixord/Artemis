import {inject, Injectable, OnDestroy, signal} from '@angular/core';
import {Subscription} from 'rxjs';
import {OverlayService} from './overlay.service';
import {ObjectSelectionService} from '@services/selection/object-selection.service';
import {OverlayType} from '@core/domains/modeling/types/overlay-mode.types';
import {SelectionResult} from '@core/domains/modeling/types/overlay.types';
import {
  GraphNodeSelectionService,
  ELEM_TO_OVERLAY,
  OVERLAY_TO_ELEM
} from '@core/domains/node-graph/services/graph-node-selection.service';
import {GraphCoreService} from '@core/domains/node-graph/services/graph-core.service';
import {MODELING_DEF} from '@core/domains/modeling/services/modeling-graph-bootstrap.service';

@Injectable({providedIn: 'root'})
export class OverlayControllerService implements OnDestroy {
  private readonly overlayService = inject(OverlayService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly graphNodeSelectionService = inject(GraphNodeSelectionService);
  private readonly graphCoreService = inject(GraphCoreService);

  readonly currentType = signal<OverlayType>(OverlayType.FACE);
  private persistedType: OverlayType = OverlayType.FACE;

  private syncingFromOverlay = false;

  private readonly graphSub: Subscription;

  constructor() {
    this.graphSub = this.graphCoreService.graph$.subscribe(graph => {
      if (graph.type !== 'Modeling' || this.syncingFromOverlay) return;

      for (const node of graph.nodes.values()) {
        if (Number(node.nodeDefId) !== MODELING_DEF.SELECTION_GROUP) continue;
        const inp = node.inputs.find(i => i.name === 'Element Type');
        if (!inp || inp.connected) break;

        const elemType = inp.value != null ? Number(inp.value) : 2;
        const overlayType = ELEM_TO_OVERLAY[elemType] ?? OverlayType.FACE;

        if (overlayType !== this.persistedType) {
          this.applyOverlayType(overlayType);
        }
        break;
      }
    });
  }

  ngOnDestroy(): void {
    this.graphSub.unsubscribe();
  }

  setOverlayType(type: OverlayType): void {
    this.syncingFromOverlay = true;
    try {
      this.persistedType = type;
      this.currentType.set(type);

      const h = this.objectSelectionService.getSelectedWasmMesh();
      if (h !== undefined) {
        this.overlayService.setActiveType(h, type);
      }

      this.graphNodeSelectionService
        .onOverlayTypeChanged(type)
        .catch(err => console.error('[OverlayController] onOverlayTypeChanged error', err));
    } finally {
      setTimeout(() => {
        this.syncingFromOverlay = false;
      }, 0);
    }
  }

  /**
   * Re-apply the last persisted overlay mode after a topology op completes.
   */
  restorePersistedType(wasmHandle: number): void {
    this.currentType.set(this.persistedType);
    this.overlayService.reregister(wasmHandle, this.persistedType);
  }

  cycleOverlayType(): void {
    const order = [OverlayType.VERTEX, OverlayType.EDGE, OverlayType.FACE];
    const next = order[(order.indexOf(this.currentType()) + 1) % order.length];
    this.setOverlayType(next);
  }

  async pickElement(pixelX: number, pixelY: number, additive: boolean): Promise<SelectionResult | null> {
    const handle = this.objectSelectionService.getSelectedWasmMesh();
    if (handle === undefined) return null;
    return this.overlayService.pick(handle, pixelX, pixelY, additive);
  }

  getSelection(wasmHandle: number): ReadonlySet<number> {
    return this.overlayService.getSelection(wasmHandle);
  }

  clearSelection(): void {
    const h = this.objectSelectionService.getSelectedWasmMesh();
    if (h !== undefined) {
      this.overlayService.clearSelection(h);
    }
  }

  private applyOverlayType(type: OverlayType): void {
    this.persistedType = type;
    this.currentType.set(type);
    const h = this.objectSelectionService.getSelectedWasmMesh();
    if (h !== undefined) {
      this.overlayService.setActiveType(h, type);
    }
  }
}
