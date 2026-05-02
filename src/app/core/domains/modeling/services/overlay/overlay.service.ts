import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { OverlayType, SelectionResult } from '@core/domains/modeling/types/overlay.types';

@Injectable({ providedIn: 'root' })
export class OverlayService {
    private readonly wasmLoaderService = inject(WasmLoaderService);

    private readonly activeType = new Map<number, OverlayType>();
    private readonly selectedSet = new Map<number, Set<number>>();

    register(objectHandle: number): void {
        if (this.activeType.has(objectHandle)) {
            return;
        }
        this.activeType.set(objectHandle, OverlayType.FACE);
        this.selectedSet.set(objectHandle, new Set());
    }

    reregister(objectHandle: number, restoreType?: OverlayType): void {
        const type = restoreType ?? this.activeType.get(objectHandle) ?? OverlayType.FACE;
        this.activeType.set(objectHandle, type);
        this.selectedSet.set(objectHandle, new Set());
        this.wasmLoaderService.setOverlayMode(objectHandle, type);
    }

    unregister(objectHandle: number): void {
        if (!this.activeType.has(objectHandle)) {
            return;
        }
        try {
            this.wasmLoaderService.removeOverlay(objectHandle);
        } catch {
            /* teardown race */
        }
        this.activeType.delete(objectHandle);
        this.selectedSet.delete(objectHandle);
    }

    isRegistered(wasmHandle: number): boolean {
        return this.activeType.has(wasmHandle);
    }

    setActiveType(objectHandle: number, type: OverlayType): void {
        if (!this.activeType.has(objectHandle)) {
            console.warn(`OverlayService.setActiveType: handle ${objectHandle} not registered.`);
            return;
        }
        this.activeType.set(objectHandle, type);
        this.selectedSet.set(objectHandle, new Set());
        this.wasmLoaderService.setOverlayMode(objectHandle, type);
    }

    getActiveType(objectHandle: number): OverlayType {
        return this.activeType.get(objectHandle) ?? OverlayType.FACE;
    }

    getSelection(objectHandle: number): ReadonlySet<number> {
        return this.selectedSet.get(objectHandle) ?? new Set();
    }

    clearSelection(objectHandle: number): void {
        if (!this.activeType.has(objectHandle)) {
            return;
        }
        this.selectedSet.set(objectHandle, new Set());
        // Re-applying the current mode resets the WASM selection buffer.
        this.wasmLoaderService.setOverlayMode(objectHandle, this.activeType.get(objectHandle)!);
    }

    async pick(wasmHandle: number, pixelX: number, pixelY: number, additive: boolean): Promise<SelectionResult | null> {
        if (!this.activeType.has(wasmHandle)) {
            console.warn(`OverlayService.pick: handle ${wasmHandle} not registered`);
            return null;
        }

        this.wasmLoaderService.dispatchPickOverlay(wasmHandle, pixelX, pixelY);
        await this.wasmLoaderService.mapPickReadback(wasmHandle);

        const hitId = this.wasmLoaderService.finishPickOverlay(wasmHandle, additive);
        if (hitId === undefined) {
            return null;
        }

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
