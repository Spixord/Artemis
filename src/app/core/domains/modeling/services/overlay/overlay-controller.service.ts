import { inject, Injectable, signal } from '@angular/core';
import { OverlayService } from './overlay.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { OverlayType } from '@core/domains/modeling/types/overlay-mode.types';
import { SelectionResult } from '@core/domains/modeling/types/overlay.types';
import { RendererService } from '@services/core/renderer.service';
import { GraphNodeSelectionService } from '@core/domains/node-graph/services/graph-node-selection.service';

@Injectable({ providedIn: 'root' })
export class OverlayControllerService {
  private readonly overlayService = inject(OverlayService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly graphNodeSelectionService = inject(GraphNodeSelectionService);

  readonly currentType = signal<OverlayType>(OverlayType.FACE);
  private persistedType: OverlayType = OverlayType.FACE;

  setOverlayType(type: OverlayType): void {
    this.persistedType = type;
    this.currentType.set(type);

    const h = this.objectSelectionService.getSelectedWasmMesh();
    if (h === undefined) {
      return;
    }

    this.overlayService.setActiveType(h, type);

    this.graphNodeSelectionService
      .onOverlayTypeChanged(type)
      .catch((err) => console.error('[OverlayController] onOverlayTypeChanged error', err));
  }

  /**
   * Re-apply the last persisted overlay mode after a topology op completes.
   * Call with the mesh's wasmHandle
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
    if (handle === undefined) {
      return null;
    }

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
}
