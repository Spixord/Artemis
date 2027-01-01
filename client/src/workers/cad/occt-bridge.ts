type Fn = (...args: any[]) => any;

type OcctModule = {
    cwrap: (name: string, ret: string | null, args: string[]) => Fn;
    FS: { writeFile(path: string, data: Uint8Array): void; unlink(path: string): void };
    UTF8ToString: (ptr: number) => string;
    _malloc: (size: number) => number;
    _free: (ptr: number) => void;
    HEAPU8: Uint8Array;
    HEAPU32: Uint32Array;
    wasmMemory?: WebAssembly.Memory;
};

const OCCT_URL = '/editor/assets/wasm/occt_bridge.js';

const OCCT_MAX_THREADS = 4;

export class OcctBridge {
    private static instance: Promise<OcctBridge> | null = null;

    static load(): Promise<OcctBridge> {
        this.instance ??= OcctBridge.init().catch((error) => {
            this.instance = null;
            throw error;
        });
        return this.instance;
    }

    private static async init(): Promise<OcctBridge> {
        const mod = await import(/* @vite-ignore */ OCCT_URL);
        const factory = typeof mod.default === 'function' ? mod.default : null;
        const m = (factory ? await factory() : mod) as OcctModule;

        for (const key of ['cwrap', '_malloc', '_free', 'HEAPU8', 'HEAPU32', 'FS'] as const) {
            if (!m[key]) {
                throw new Error(`OCCT bridge did not expose ${key}`);
            }
        }

        const bridge = new OcctBridge(m);

        // Must run before any other OCCT call; the pool size is fixed on first creation.
        bridge.initThreadPool();

        return bridge;
    }

    private readonly initThreadPoolFn: Fn;
    private readonly loadStepFn: Fn;
    private readonly loadXbfFn: Fn;
    private readonly structureFn: Fn;
    private readonly tessellateFn: Fn;
    private readonly meshAllFn: Fn;
    private readonly assetFreeFn: Fn;
    private readonly meshFreeFn: Fn;
    private readonly positionsFn: Fn;
    private readonly indicesFn: Fn;
    private readonly freeStringFn: Fn;

    private constructor(private readonly m: OcctModule) {
        this.initThreadPoolFn = m.cwrap('occt_init_threadpool', 'number', ['number']);
        this.loadStepFn = m.cwrap('occt_asset_load_step', 'bigint', ['string', 'number']);
        this.loadXbfFn = m.cwrap('occt_asset_load_xbf', 'bigint', ['string', 'number']);
        this.structureFn = m.cwrap('occt_asset_get_structure_json', 'number', ['bigint']);
        this.tessellateFn = m.cwrap('occt_asset_tessellate_part', 'bigint', [
            'bigint',
            'bigint',
            'number',
            'number',
            'number',
            'number',
            'number',
        ]);
        this.meshAllFn = m.cwrap('occt_asset_mesh_all', 'number', [
            'bigint',
            'number',
            'number',
            'number',
            'number',
            'number',
        ]);
        this.assetFreeFn = m.cwrap('occt_asset_free', null, ['bigint']);
        this.meshFreeFn = m.cwrap('occt_mesh_free', null, ['bigint']);
        this.positionsFn = m.cwrap('occt_mesh_positions', 'number', ['bigint', 'number']);
        this.indicesFn = m.cwrap('occt_mesh_indices', 'number', ['bigint', 'number']);
        this.freeStringFn = m.cwrap('occt_free_string', null, ['number']);
    }

    private initThreadPool(): void {
        const cores = typeof navigator === 'undefined' ? 1 : navigator.hardwareConcurrency || 1;
        const requested = Math.max(1, Math.min(OCCT_MAX_THREADS, cores));
        const actual = Number(this.initThreadPoolFn(requested));

        console.info(`[OCCT] thread pool: ${actual} threads (requested ${requested})`);
    }

    writeTempFile(fileName: string, bytes: Uint8Array): string {
        const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `/tmp/${Date.now()}_${safe}`;
        this.m.FS.writeFile(path, bytes);
        return path;
    }

    removeTempFile(path: string): void {
        try {
            this.m.FS.unlink(path);
        } catch {
            /* ignore */
        }
    }

    loadStep(path: string): bigint {
        return this.load(this.loadStepFn, path);
    }

    loadXbf(path: string): bigint {
        return this.load(this.loadXbfFn, path);
    }

    private load(fn: Fn, path: string): bigint {
        return this.withErrorOut((err) => {
            const id = fn(path, err) as bigint;
            if (id <= 0n) {
                throw new Error('OCCT asset load returned a null handle');
            }
            return id;
        });
    }

    structureJson(assetId: bigint): string {
        const ptr = this.structureFn(assetId) as number;
        if (!ptr) {
            throw new Error(`OCCT: failed to get structure for asset ${assetId}`);
        }
        try {
            return this.m.UTF8ToString(ptr);
        } finally {
            this.freeStringFn(ptr);
        }
    }

    meshAll(assetId: bigint, linear: number, angular: number): void {
        const ok = this.withErrorOut((err) => this.meshAllFn(assetId, linear, angular, 0, 1, err) as number);
        if (!ok) {
            throw new Error('OCCT asset tessellation failed');
        }
    }

    tessellate(assetId: bigint, partId: bigint, linear: number, angular: number): bigint {
        return this.withErrorOut((err) => {
            const id = this.tessellateFn(assetId, partId, linear, angular, 0, 0, err) as bigint;
            if (id <= 0n) {
                throw new Error(`OCCT tessellation returned a null mesh for part ${partId}`);
            }
            return id;
        });
    }

    /** Copies the buffers out of WASM memory; call before freeMesh. */
    readMesh(meshId: bigint): { positions: Uint8Array; indices: Uint8Array } {
        return {
            positions: this.readBuffer(meshId, this.positionsFn, Float32Array.BYTES_PER_ELEMENT),
            indices: this.readBuffer(meshId, this.indicesFn, Uint32Array.BYTES_PER_ELEMENT),
        };
    }

    freeMesh(meshId: bigint): void {
        this.meshFreeFn(meshId);
    }

    freeAsset(assetId: bigint): void {
        this.assetFreeFn(assetId);
    }

    private heap(): { u8: Uint8Array; u32: Uint32Array } {
        // wasmMemory.buffer always reflects the current size
        const buffer = this.m.wasmMemory?.buffer;
        if (buffer) {
            return { u8: new Uint8Array(buffer), u32: new Uint32Array(buffer) };
        }
        return { u8: this.m.HEAPU8, u32: this.m.HEAPU32 }; // fallback
    }

    private readBuffer(meshId: bigint, fn: Fn, bytesPer: number): Uint8Array {
        const countOut = this.m._malloc(4);
        if (!countOut) {
            throw new Error('OCCT: failed to allocate count pointer');
        }
        try {
            // eslint-disable-next-line no-bitwise
            this.heap().u32[countOut >>> 2] = 0;
            const ptr = fn(meshId, countOut) as number;

            // The call above may have grown memory, so take views again.
            const { u8, u32 } = this.heap();
            // eslint-disable-next-line no-bitwise
            const count = u32[countOut >>> 2];

            if (!ptr || !count) {
                return new Uint8Array(0);
            }

            const end = ptr + count * bytesPer;
            if (end > u8.length) {
                throw new Error(`OCCT: mesh buffer out of heap range (ptr ${ptr}, end ${end}, heap ${u8.length})`);
            }

            // slice() copies into a normal ArrayBuffer, even with a SharedArrayBuffer heap.
            return u8.slice(ptr, end);
        } finally {
            this.m._free(countOut);
        }
    }

    private withErrorOut<T>(cb: (errorOut: number) => T): T {
        const errorOut = this.m._malloc(4);
        if (!errorOut) {
            throw new Error('OCCT: failed to allocate error pointer');
        }
        // eslint-disable-next-line no-bitwise
        this.m.HEAPU32[errorOut >>> 2] = 0;
        try {
            const result = cb(errorOut);
            // eslint-disable-next-line no-bitwise
            const errPtr = this.m.HEAPU32[errorOut >>> 2];
            if (errPtr) {
                const message = this.m.UTF8ToString(errPtr);
                this.freeStringFn(errPtr);
                throw new Error(message || 'OCCT operation failed');
            }
            return result;
        } finally {
            this.m._free(errorOut);
        }
    }
}
