import { inject, Injectable } from '@angular/core';
import { ArtemisWasmModule } from '@services/core/wasm/wasm-module.types';
import { ErrorService } from '@core/errors/services/error.service';

type OcctBridgeModule = {
    cwrap: (name: string, returnType: string | null, argTypes: string[]) => (...args: any[]) => any;

    FS: {
        writeFile: (path: string, data: Uint8Array) => void;
        unlink?: (path: string) => void;
    };

    UTF8ToString: (ptr: number, len?: number) => string;

    _malloc: (size: number) => number;
    _free: (ptr: number) => void;

    HEAPU8: Uint8Array;
    HEAPU32: Uint32Array;

    [key: string]: any;
};

@Injectable({
    providedIn: 'root',
})
export class WasmLoaderService {
    private static instance: WasmLoaderService;
    private readonly errors = inject(ErrorService);

    private module: ArtemisWasmModule | null = null;
    private initialized = false;
    private initPromise: Promise<void> | null = null;
    private occtBridge: OcctBridgeModule | null = null;

    private occtInitPromise: Promise<void> | null = null;

    private occtLoadStep: ((path: string, errorOut: number) => bigint) | null = null;
    private occtGetStructure: ((assetId: bigint) => number) | null = null;
    private occtFreeString: ((ptr: number) => void) | null = null;

    private occtTessellate:
        | ((
              assetId: bigint,
              partId: bigint,
              linearDeflection: number,
              angularDeflection: number,
              relative: number,
              parallel: number,
              errorOut: number,
          ) => bigint)
        | null = null;

    private occtAssetFree: ((assetId: bigint) => void) | null = null;

    private occtMeshFree: ((meshId: bigint) => void) | null = null;

    private occtMeshPositions: ((meshId: bigint, countOut: number) => number) | null = null;

    private occtMeshIndices: ((meshId: bigint, countOut: number) => number) | null = null;

    private occtMeshVertexCount: ((meshId: bigint) => bigint) | null = null;

    private occtMeshFaceCount: ((meshId: bigint) => bigint) | null = null;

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

    async ensureOcctBridge(): Promise<void> {
        if (this.occtBridge) {
            return;
        }

        if (this.occtInitPromise) {
            return this.occtInitPromise;
        }

        this.occtInitPromise = this.initializeOcctBridge();

        try {
            await this.occtInitPromise;
        } catch (error) {
            this.occtInitPromise = null;
            throw error;
        }
    }

    private async initializeOcctBridge(): Promise<void> {
        const occtPath = '/editor/assets/wasm/occt_bridge.js';

        const mod = await import(
            /* @vite-ignore */
            occtPath
        );

        const factory = typeof mod.default === 'function' ? mod.default : null;

        const instance = factory ? await factory() : mod;

        if (typeof instance.cwrap !== 'function') {
            throw new Error('OCCT bridge did not expose cwrap');
        }

        if (typeof instance._malloc !== 'function' || typeof instance._free !== 'function') {
            throw new Error('OCCT bridge did not expose _malloc/_free');
        }

        if (!instance.HEAPU8 || !instance.HEAPU32) {
            throw new Error('OCCT bridge did not expose HEAPU8/HEAPU32');
        }

        this.occtBridge = instance as OcctBridgeModule;

        this.occtLoadStep = this.occtBridge.cwrap('occt_asset_load_step', 'bigint', ['string', 'number']);

        this.occtGetStructure = this.occtBridge.cwrap('occt_asset_get_structure_json', 'number', ['bigint']);

        this.occtTessellate = this.occtBridge.cwrap('occt_asset_tessellate_part', 'bigint', [
            'bigint',
            'bigint',
            'number',
            'number',
            'number',
            'number',
            'number',
        ]);

        this.occtAssetFree = this.occtBridge.cwrap('occt_asset_free', null, ['bigint']);

        this.occtMeshFree = this.occtBridge.cwrap('occt_mesh_free', null, ['bigint']);

        this.occtMeshPositions = this.occtBridge.cwrap('occt_mesh_positions', 'number', ['bigint', 'number']);

        this.occtMeshIndices = this.occtBridge.cwrap('occt_mesh_indices', 'number', ['bigint', 'number']);

        this.occtMeshVertexCount = this.occtBridge.cwrap('occt_mesh_vertex_count', 'bigint', ['bigint']);

        this.occtMeshFaceCount = this.occtBridge.cwrap('occt_mesh_face_count', 'bigint', ['bigint']);

        this.occtFreeString = this.occtBridge.cwrap('occt_free_string', null, ['number']);

        this.installOcctGlobals();
    }

    private withErrorOut<T>(callback: (errorOut: number) => T): T {
        if (!this.occtBridge) {
            throw new Error('OCCT bridge not initialized');
        }

        const errorOut = this.occtBridge._malloc(4);

        if (!errorOut) {
            throw new Error('OCCT: failed to allocate error output pointer');
        }

        // eslint-disable-next-line no-bitwise
        this.occtBridge.HEAPU32[errorOut >>> 2] = 0;

        try {
            const result = callback(errorOut);

            // eslint-disable-next-line no-bitwise
            const errorPtr = this.occtBridge.HEAPU32[errorOut >>> 2];

            if (errorPtr) {
                const message = this.occtBridge.UTF8ToString(errorPtr);

                this.occtFreeString?.(errorPtr);

                throw new Error(message || 'OCCT operation failed');
            }

            return result;
        } finally {
            this.occtBridge._free(errorOut);
        }
    }

    private installOcctGlobals(): void {
        const global = globalThis as Record<string, unknown>;

        global['occt_asset_load_step'] = (vfsPath: string): bigint => {
            this.requireOcctBridge();

            return this.withErrorOut((errorOut) => {
                const handle = this.occtLoadStep!(vfsPath, errorOut);

                if (handle <= 0n) {
                    throw new Error('OCCT asset load returned a null handle');
                }

                return handle;
            });
        };

        global['occt_asset_get_structure_json'] = (assetId: bigint): string => {
            this.requireOcctBridge();

            const ptr = this.occtGetStructure!(assetId);

            if (!ptr) {
                throw new Error(`OCCT: failed to get structure for asset ${assetId}`);
            }

            try {
                return this.occtBridge!.UTF8ToString(ptr);
            } finally {
                this.occtFreeString!(ptr);
            }
        };

        global['occt_asset_tessellate_part'] = (
            assetId: bigint,
            partId: bigint,
            linearDeflection: number,
            angularDeflection: number,
            relativeDeflection: boolean,
            parallel: boolean,
        ): bigint => {
            this.requireOcctBridge();

            return this.withErrorOut((errorOut) => {
                const handle = this.occtTessellate!(
                    assetId,
                    partId,
                    linearDeflection,
                    angularDeflection,
                    relativeDeflection ? 1 : 0,
                    parallel ? 1 : 0,
                    errorOut,
                );

                if (handle <= 0n) {
                    throw new Error('OCCT tessellation returned a null handle');
                }

                return handle;
            });
        };

        global['occt_asset_free'] = (assetId: bigint): void => {
            this.requireOcctBridge();

            this.occtAssetFree!(assetId);
        };

        global['occt_mesh_free'] = (meshId: bigint): void => {
            this.requireOcctBridge();

            this.occtMeshFree!(meshId);
        };

        global['occt_mesh_positions_bytes'] = (meshId: bigint): Uint8Array => {
            this.requireOcctBridge();

            const countOut = this.occtBridge!._malloc(4);

            if (!countOut) {
                throw new Error('OCCT: failed to allocate position count pointer');
            }

            try {
                // eslint-disable-next-line no-bitwise
                this.occtBridge!.HEAPU32[countOut >>> 2] = 0;

                const ptr = this.occtMeshPositions!(meshId, countOut);

                // eslint-disable-next-line no-bitwise
                const floatCount = this.occtBridge!.HEAPU32[countOut >>> 2];

                if (!ptr || floatCount === 0) {
                    return new Uint8Array();
                }

                const byteCount = floatCount * Float32Array.BYTES_PER_ELEMENT;

                return this.occtBridge!.HEAPU8.slice(ptr, ptr + byteCount);
            } finally {
                this.occtBridge!._free(countOut);
            }
        };

        global['occt_mesh_indices_bytes'] = (meshId: bigint): Uint8Array => {
            this.requireOcctBridge();

            const countOut = this.occtBridge!._malloc(4);

            if (!countOut) {
                throw new Error('OCCT: failed to allocate index count pointer');
            }

            try {
                // eslint-disable-next-line no-bitwise
                this.occtBridge!.HEAPU32[countOut >>> 2] = 0;

                const ptr = this.occtMeshIndices!(meshId, countOut);

                // eslint-disable-next-line no-bitwise
                const indexCount = this.occtBridge!.HEAPU32[countOut >>> 2];

                if (!ptr || indexCount === 0) {
                    return new Uint8Array();
                }

                const byteCount = indexCount * Uint32Array.BYTES_PER_ELEMENT;

                return this.occtBridge!.HEAPU8.slice(ptr, ptr + byteCount);
            } finally {
                this.occtBridge!._free(countOut);
            }
        };

        global['occt_mesh_vertex_count'] = (meshId: bigint): bigint => {
            this.requireOcctBridge();

            return this.occtMeshVertexCount!(meshId);
        };

        global['occt_mesh_face_count'] = (meshId: bigint): bigint => {
            this.requireOcctBridge();

            return this.occtMeshFaceCount!(meshId);
        };
    }

    private requireOcctBridge(): void {
        if (
            !this.occtBridge ||
            !this.occtLoadStep ||
            !this.occtGetStructure ||
            !this.occtTessellate ||
            !this.occtAssetFree ||
            !this.occtMeshFree ||
            !this.occtMeshPositions ||
            !this.occtMeshIndices ||
            !this.occtMeshVertexCount ||
            !this.occtMeshFaceCount ||
            !this.occtFreeString
        ) {
            throw new Error('OCCT bridge not initialized');
        }
    }

    async writeOcctTempFile(fileName: string, bytes: Uint8Array): Promise<string> {
        await this.ensureOcctBridge();

        const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const vfsPath = `/tmp/${Date.now()}_${safeName}`;

        this.occtBridge!.FS.writeFile(vfsPath, bytes);
        return vfsPath;
    }

    removeOcctTempFile(vfsPath: string): void {
        try {
            this.occtBridge?.FS.unlink?.(vfsPath);
        } catch {
            // ignore
        }
    }
}
