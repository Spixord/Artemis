import { inject, Injectable, signal } from '@angular/core';
import { OverlayService } from './overlay.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { OverlayType } from '@core/domains/modeling/types/overlay-mode.types';
import { SelectionResult } from '@core/domains/modeling/types/overlay.types';

@Injectable({ providedIn: 'root' })
export class OverlayControllerService {
  private readonly overlayService = inject(OverlayService);
  private readonly objectSelectionService = inject(ObjectSelectionService);

  readonly currentType = signal<OverlayType>(OverlayType.FACE);
  private persistedType: OverlayType = OverlayType.FACE;

  /** World-space snap threshold for vertex/edge picking. */
  pickThreshold = 0.05;

  setOverlayType(type: OverlayType): void {
    this.persistedType = type;
    this.currentType.set(type);

    const h = this.objectSelectionService.getSelectedWasmMesh();
    if (h === undefined) {
      return;
    }

    this.overlayService.setActiveType(h, type);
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

  async pickElement(
    ndcX: number,
    ndcY: number,
    proj: Float32Array,
    view: Float32Array,
    additive: boolean,
  ): Promise<SelectionResult | null> {
    const h = this.objectSelectionService.getSelectedWasmMesh();
    if (h === undefined) {
      return null;
    }

    return this.overlayService.pick(h, ndcX, ndcY, proj, view, this.pickThreshold, additive);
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
