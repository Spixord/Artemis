import { inject, Injectable } from '@angular/core';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { EngineClientService } from '@services/core/wasm/engine-client.service';

@Injectable({
    providedIn: 'root',
})
export class WasmSceneApiService {
    private readonly wasmInvokerService = inject(WasmInvokerService);
    private readonly engine = inject(EngineClientService);

    getNodeForObject(objectHandle: number): Promise<number> {
        return this.wasmInvokerService.callAsync('scene.getNodeForObject', () =>
            this.engine.call('get_node_for_object', [objectHandle]),
        );
    }

    getObjectForNode(nodeId: number): Promise<number> {
        return this.wasmInvokerService.callAsync('scene.getObjectForNode', () =>
            this.engine.call('get_object_for_node', [nodeId]),
        );
    }

    setDisplayNode(nodeId: number): Promise<void> {
        return this.wasmInvokerService.callAsync('scene.setDisplayNode', () =>
            // eslint-disable-next-line no-bitwise
            this.engine.call('set_display_node', [nodeId >>> 0]),
        );
    }

    getDisplayNode(): Promise<number> {
        return this.wasmInvokerService.callAsync('scene.getDisplayNode', () =>
            this.engine.call('get_display_node', []),
        );
    }

    getSceneOutlinerRevision(): Promise<bigint> {
        return this.wasmInvokerService.callAsync('scene.getSceneOutlinerRevision', () =>
            this.engine.call('get_scene_outliner_revision', []),
        );
    }

    getSceneOutlinerSnapshot(): Promise<string> {
        return this.wasmInvokerService.callAsync('scene.getSceneOutlinerSnapshot', () =>
            this.engine.call('get_scene_outliner_snapshot', []),
        );
    }

    exportSceneForHost(): Promise<Uint8Array> {
        return this.wasmInvokerService.callAsync('scene.exportSceneForHost', () =>
            this.engine.call('export_scene_for_host', []),
        );
    }
}
