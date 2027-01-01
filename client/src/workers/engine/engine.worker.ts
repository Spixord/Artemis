/// <reference lib="webworker" />
import type { ArtemisWasmModule } from '@services/core/wasm/wasm-module.types';

const WASM_URL = '/editor/assets/wasm/artemis_runtime.js';
const scope = self as unknown as DedicatedWorkerGlobalScope;

const engine = (async () => {
    const module = (await import(/* @vite-ignore */ WASM_URL)) as ArtemisWasmModule;
    await module.default();
    return module.ArtemisEngine.init_engine();
})();

scope.onmessage = async ({ data: { id, method, args } }) => {
    try {
        const target = (await engine) as any;
        const log = method !== 'take_frame';
        if (log) {console.log(`[worker] start #${id} ${method}`);}
        const result = target[method](...args);
        if (log) {console.log(`[worker] done #${id} ${method}`);}
        scope.postMessage({ id, result }, ArrayBuffer.isView(result) ? [result.buffer] : []);
    } catch (error) {
        scope.postMessage({ id, error });
    }
};
