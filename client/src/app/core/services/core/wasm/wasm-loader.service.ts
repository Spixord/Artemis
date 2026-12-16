import { inject, Injectable } from '@angular/core';
import { ArtemisRendererInstance, ArtemisWasmModule } from '@services/core/wasm/wasm-module.types';
import { ErrorService } from '@core/errors/services/error.service';
import { EngineClientService } from '@services/core/wasm/engine-client.service';

@Injectable({
    providedIn: 'root',
})
export class WasmLoaderService {
    private static instance: WasmLoaderService;
    private readonly errors = inject(ErrorService);
    private readonly engineClient = inject(EngineClientService);

    private renderer: ArtemisRendererInstance | null = null;
    private modulePromise: Promise<ArtemisWasmModule> | null = null;
    private initialized = false;
    private initPromise: Promise<void> | null = null;
    private readyWaiters: { resolve: () => void; reject: (error: unknown) => void }[] = [];

    constructor() {
        if (WasmLoaderService.instance) {
            return WasmLoaderService.instance;
        }
        WasmLoaderService.instance = this;
    }

    private loadModule(): Promise<ArtemisWasmModule> {
        this.modulePromise ??= (async () => {
            const wasmPath = '/editor/assets/wasm/artemis_runtime.js';

            const module = (await import(
                /* @vite-ignore */
                wasmPath
            )) as ArtemisWasmModule;

            await module.default();
            return module;
        })();

        return this.modulePromise;
    }

    async initEngine(): Promise<void> {
        await this.engineClient.call('get_display_node', []); // resolves once the worker is ready
    }

    async initRenderer(device: GPUDevice, queue: GPUQueue): Promise<void> {
        if (this.renderer) {
            return;
        }
        const module = await this.loadModule();
        this.renderer ??= module.ArtemisRenderer.init_renderer(device, queue);
    }

    getRenderer(): ArtemisRendererInstance {
        if (!this.renderer) {
            throw new Error('WASM renderer not initialized.');
        }
        return this.renderer;
    }

    init(device: GPUDevice, queue: GPUQueue): Promise<void> {
        if (this.initialized) {
            return Promise.resolve();
        }

        if (!this.initPromise) {
            this.initPromise = (async () => {
                try {
                    await this.initEngine();
                    await this.initRenderer(device, queue);

                    this.initialized = true;
                    this.readyWaiters.splice(0).forEach((waiter) => waiter.resolve());
                } catch (error) {
                    this.initPromise = null;

                    const normalizedError = error instanceof Error ? error : new Error(String(error));
                    const reported = this.errors.report(normalizedError, 'wasm.init');

                    this.readyWaiters.splice(0).forEach((waiter) => waiter.reject(reported));

                    throw reported;
                }
            })();
        }

        return this.initPromise;
    }

    /** Resolves when engine + renderer are up; rejects if initialization fails. */
    whenInitialized(): Promise<void> {
        if (this.initialized) {
            return Promise.resolve();
        }

        return new Promise<void>((resolve, reject) => this.readyWaiters.push({ resolve, reject }));
    }

    isInitialized(): boolean {
        return this.initialized;
    }

    async ready(): Promise<void> {
        if (this.initialized) {
            return;
        }

        if (!this.initPromise) {
            throw this.errors.report(new Error('WASM initialization has not started.'), 'wasm.ready');
        }

        return this.initPromise;
    }
}
