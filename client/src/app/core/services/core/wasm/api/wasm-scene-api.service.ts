import { inject, Injectable } from '@angular/core';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { ArtemisEngineInstance } from '@services/core/wasm/wasm-module.types';

@Injectable({
    providedIn: 'root',
})
export class WasmSceneApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisEngineInstance {
        return this.wasmLoaderService.getEngine();
    }

    getNodeForObject(objectHandle: number): number {
        return this.wasmInvokerService.call('scene.getNodeForObject', () => this.api.get_node_for_object(objectHandle));
    }

    getObjectForNode(nodeId: number): number {
        return this.wasmInvokerService.call('scene.getObjectForNode', () => this.api.get_object_for_node(nodeId));
    }

    setDisplayNode(nodeId: number): void {
        // eslint-disable-next-line no-bitwise
        this.wasmInvokerService.call('scene.setDisplayNode', () => this.api.set_display_node(nodeId >>> 0));
    }

    getDisplayNode(): number {
        return this.wasmInvokerService.call('scene.getDisplayNode', () => this.api.get_display_node());
    }

    getSceneOutlinerRevision(): bigint {
        return this.wasmInvokerService.call('scene.getSceneOutlinerRevision', () =>
            this.api.get_scene_outliner_revision(),
        );
    }

    getSceneOutlinerSnapshot(): string {
        return this.wasmInvokerService.call('scene.getSceneOutlinerSnapshot', () =>
            this.api.get_scene_outliner_snapshot(),
        );
    }
}
