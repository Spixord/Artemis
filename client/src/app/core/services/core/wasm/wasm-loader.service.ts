import { inject, Injectable } from '@angular/core';
import { ArtemisWasmModule } from '@services/core/wasm/wasm-module.types';
import { ErrorService } from '@core/errors/services/error.service';

@Injectable({
    providedIn: 'root',
})
export class WasmLoaderService {
    private static instance: WasmLoaderService;
    private readonly errors = inject(ErrorService);

    private module: ArtemisWasmModule | null = null;
    private initialized = false;
    private initPromise: Promise<void> | null = null;

    constructor() {
        if (WasmLoaderService.instance) {
            return WasmLoaderService.instance;
        }
        WasmLoaderService.instance = this;
    }

    init(device: GPUDevice, queue: GPUQueue): Promise<void> {
        if (this.initialized) {
            return Promise.resolve();
        }

        if (this.initPromise) {
            return this.initPromise;
        }

        this.initPromise = this.doInit(device, queue);

        return this.initPromise;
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

    getModule(): ArtemisWasmModule {
        if (!this.module || !this.initialized) {
            throw new Error('WASM not initialized.');
        }

        return this.module;
    }

    private async doInit(device: GPUDevice, queue: GPUQueue): Promise<void> {
        try {
            const wasmPath = '/editor/assets/wasm/artemis_runtime.js';

            const module = (await import(
                /* @vite-ignore */
                wasmPath
            )) as ArtemisWasmModule;

            // Initialize the wasm-bindgen module.
            await module.default();

            // Initialize the Artemis Rust engine.
            await module.init_engine(device, queue);

            // Publish only after successful initialization.
            this.module = module;
            this.initialized = true;
        } catch (error) {
            this.module = null;
            this.initialized = false;
            this.initPromise = null;

            throw this.errors.report(error, 'wasm.init');
        }
    }
}
