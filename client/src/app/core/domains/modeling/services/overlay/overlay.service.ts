import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { OverlayType } from '@core/domains/modeling/types/overlay-mode.types';
import { WasmRenderingApiService } from '@services/core/wasm/api/wasm-rendering-api.service';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';

@Injectable({ providedIn: 'root' })
export class OverlayService {
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);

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
        this.wasmSelectionApiService.setOverlayMode(objectHandle, type);
    }

    unregister(objectHandle: number): void {
        if (!this.activeType.has(objectHandle)) {
            return;
        }
        try {
            this.wasmSelectionApiService.removeOverlay(objectHandle);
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
        this.wasmSelectionApiService.setOverlayMode(objectHandle, type);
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
        this.wasmSelectionApiService.setOverlayMode(objectHandle, this.activeType.get(objectHandle)!);
    }

    disposeAll(): void {
        for (const h of [...this.activeType.keys()]) {
            this.unregister(h);
        }
    }
}
