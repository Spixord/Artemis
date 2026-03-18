import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { OverlayType, SelectionResult } from '@core/domains/modeling/types/overlay.types';

@Injectable({ providedIn: 'root' })
export class OverlayService {
  private readonly wasmLoaderService = inject(WasmLoaderService);

  private readonly activeType = new Map<number, OverlayType>();
  private readonly selectedSet = new Map<number, Set<number>>();

  register(wasmHandle: number): void {
    if (this.activeType.has(wasmHandle)) {
      return;
    }
    this.activeType.set(wasmHandle, OverlayType.FACE);
    this.selectedSet.set(wasmHandle, new Set());
  }

  reregister(wasmHandle: number, restoreType?: OverlayType): void {
    const type = restoreType ?? this.activeType.get(wasmHandle) ?? OverlayType.FACE;
    this.activeType.set(wasmHandle, type);
    this.selectedSet.set(wasmHandle, new Set());
    this.wasmLoaderService.setOverlayMode(wasmHandle, type);
  }

  unregister(wasmHandle: number): void {
    if (!this.activeType.has(wasmHandle)) {
      return;
    }
    try {
      this.wasmLoaderService.removeOverlay(wasmHandle);
    } catch {
      /* teardown race */
    }
    this.activeType.delete(wasmHandle);
    this.selectedSet.delete(wasmHandle);
  }

  isRegistered(wasmHandle: number): boolean {
    return this.activeType.has(wasmHandle);
  }

  setActiveType(wasmHandle: number, type: OverlayType): void {
    if (!this.activeType.has(wasmHandle)) {
      console.warn(`OverlayService.setActiveType: handle ${wasmHandle} not registered.`);
      return;
    }
    this.activeType.set(wasmHandle, type);
    this.selectedSet.set(wasmHandle, new Set());
    this.wasmLoaderService.setOverlayMode(wasmHandle, type);
  }

  getActiveType(wasmHandle: number): OverlayType {
    return this.activeType.get(wasmHandle) ?? OverlayType.FACE;
  }

  getSelection(wasmHandle: number): ReadonlySet<number> {
    return this.selectedSet.get(wasmHandle) ?? new Set();
  }

  clearSelection(wasmHandle: number): void {
    if (!this.activeType.has(wasmHandle)) {
      return;
    }
    this.selectedSet.set(wasmHandle, new Set());
    // Re-applying the current mode resets the WASM selection buffer.
    this.wasmLoaderService.setOverlayMode(wasmHandle, this.activeType.get(wasmHandle)!);
  }

  async pick(
    wasmHandle: number,
    ndcX: number,
    ndcY: number,
    proj: Float32Array,
    view: Float32Array,
    threshold: number,
    additive: boolean,
  ): Promise<SelectionResult | null> {
    if (!this.activeType.has(wasmHandle)) {
      console.warn(`OverlayService.pick: handle ${wasmHandle} not registered`);
      return null;
    }

    this.wasmLoaderService.dispatchPickOverlay(wasmHandle, ndcX, ndcY, proj, view, threshold);
    await this.wasmLoaderService.mapPickReadback(wasmHandle);

    const hitId = this.wasmLoaderService.finishPickOverlay(wasmHandle, additive);
    if (hitId === undefined) {
      return null;
    }

    // Sync JS cache from WASM's authoritative selection buffer.
    const raw = this.wasmLoaderService.getOverlaySelection(wasmHandle) as Uint32Array;
    this.selectedSet.set(wasmHandle, new Set(raw));

    return { type: this.activeType.get(wasmHandle)!, index: hitId };
  }

  disposeAll(): void {
    for (const h of [...this.activeType.keys()]) {
      this.unregister(h);
    }
  }
}
