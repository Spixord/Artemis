import { ArtemisEngine, ArtemisRenderer } from '@assets/wasm/artemis_runtime';

export type ArtemisWasmModule = typeof import('@assets/wasm/artemis_runtime');
export type ArtemisEngineInstance = ArtemisEngine;
export type ArtemisRendererInstance = ArtemisRenderer;
