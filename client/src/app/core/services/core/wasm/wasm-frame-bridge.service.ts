import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { EngineClientService } from './engine-client.service';

@Injectable({ providedIn: 'root' })
export class WasmFrameBridgeService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private readonly engine = inject(EngineClientService);
    private running: Promise<void> | null = null;
    private dirty = false;
    private viewportId = 0;
    private pumping = false;

    runTape(viewportId: number): Promise<void> {
        this.viewportId = viewportId;
        this.dirty = true;
        return (this.running ??= this.drain());
    }

    /** Cheap when nothing changed: the engine returns an empty frame. */
    async syncScene(viewportId: number): Promise<void> {
        const frame = await this.wasmInvokerService.callAsync('bridge.syncScene', () =>
            this.engine.call('take_frame', []),
        );
        this.apply(viewportId, frame);
    }

    private async drain(): Promise<void> {
        try {
            while (this.dirty) {
                this.dirty = false;
                const frame = await this.wasmInvokerService.callAsync('bridge.runTape', () =>
                    this.engine.call('run_tape', []),
                );
                this.apply(this.viewportId, frame);
            }
        } finally {
            this.running = null;
        }
    }

    private apply(viewportId: number, frame: Uint8Array): void {
        this.wasmInvokerService.call('bridge.applyFrame', () =>
            this.wasmLoaderService.getRenderer().apply_graph_frame(viewportId, frame),
        );
        void this.settlePicks();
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
                await this.engine.call('commit_picks', [batch], [batch.buffer]);
            }
        } catch (error) {
            console.error('[WasmFrameBridgeService] pick readback failed', error);
        } finally {
            this.pumping = false;
        }
    }
}
