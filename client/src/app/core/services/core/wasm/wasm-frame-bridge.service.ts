import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';

@Injectable({ providedIn: 'root' })
export class WasmFrameBridgeService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);
    private pumping = false;

    runTape(viewportId: number): void {
        this.wasmInvokerService.call('bridge.runTape', () => {
            const frame = this.wasmLoaderService.getEngine().run_tape();
            this.wasmLoaderService.getRenderer().apply_graph_frame(viewportId, frame);
        });

        void this.settlePicks();
    }

    /** Cheap when nothing changed: the engine returns an empty frame. */
    syncScene(viewportId: number): void {
        this.wasmInvokerService.call('bridge.syncScene', () => {
            const frame = this.wasmLoaderService.getEngine().take_frame();
            this.wasmLoaderService.getRenderer().apply_graph_frame(viewportId, frame);
        });
    }

    private async settlePicks(): Promise<void> {
        if (this.pumping) {
            return;
        }
        this.pumping = true;

        try {
            for (;;) {
                const renderer = this.wasmLoaderService.getRenderer();
                const promises = renderer.pending_pick_promises();

                if (promises.length === 0) {
                    return;
                }

                try {
                    await Promise.all(promises);
                } catch (error) {
                    renderer.drop_picks();
                    throw error;
                }

                const batch = renderer.finish_picks();
                this.wasmLoaderService.getEngine().commit_picks(batch);
            }
        } catch (error) {
            console.error('[WasmFrameBridgeService] pick readback failed', error);
        } finally {
            this.pumping = false;
        }
    }
}
