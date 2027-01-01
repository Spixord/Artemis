import { inject, Injectable } from '@angular/core';
import { ToolRegistryService } from '@core/tools/services/tool-registry.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { RendererService } from '@services/core/renderer.service';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';
import { NONE } from '@core/domains/node-graph/types/node-graph.types';

/** Viewport implementations of the non-tool shortcut ids. Provided per viewport workspace. */
@Injectable()
export class ViewportShortcutsService {
    private readonly toolRegistryService = inject(ToolRegistryService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly sceneHelpersService = inject(SceneHelpersService);
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly rendererService = inject(RendererService);
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);

    register(viewportId: () => number): void {
        const actions: Record<string, () => void | Promise<void>> = {
            'select-all': () => this.objectSelectionService.selectAllMeshes(),
            'toggle-grid': () => this.sceneHelpersService.toggleGrid(viewportId()),
            'frame-selection': () => this.frameSelection(viewportId()),
        };

        for (const [id, action] of Object.entries(actions)) {
            this.toolRegistryService.registerShortcutAction(id, action);
        }
    }

    private async frameSelection(viewportId: number): Promise<void> {
        const nodeId = this.objectSelectionService.getSelectedNodeId();
        if (nodeId === NONE) {
            return;
        }

        const bounds = await this.wasmSelectionApiService.getNodeObjectBounds(nodeId);
        if (bounds) {
            this.rendererService.frameBounds(viewportId, this.sceneFacadeService.camera, bounds);
        }
    }
}
