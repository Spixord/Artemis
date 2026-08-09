import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { AssetDependencyService } from './asset-dependency.service';
import { SerializationContext } from '@features/extensions/base-extension';
import { PersistedSceneDocument } from '@core/domains/node-graph/types/node-graph.types';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';

@Injectable({
    providedIn: 'root',
})
export class SceneSerializerService {
    private readonly assetDependency = inject(AssetDependencyService);
    private readonly graphCoreService = inject(GraphCoreService);

    createSerializationContext(scene: THREE.Scene): SerializationContext {
        const assets = this.assetDependency.extractAssets(scene);
        const nodeIndexMap = new Map<string, number>();
        const materialIndexMap = new Map<string, number>();
        const textureIndexMap = new Map<string, number>();

        assets.objects.forEach((obj, index) => nodeIndexMap.set(obj.uuid, index));
        assets.materials.forEach((mat, index) => materialIndexMap.set(mat.uuid, index));
        assets.textures.forEach((tex, index) => textureIndexMap.set(tex.uuid, index));

        return {
            scene,
            objects: assets.objects,
            materials: assets.materials,
            textures: assets.textures,
            geometries: assets.geometries,
            nodeIndexMap,
            materialIndexMap,
            textureIndexMap,
        };
    }

    async serializeScene(sceneId: string): Promise<{
        document: PersistedSceneDocument;
    }> {
        const graphPart = this.graphCoreService.exportGraphDocument();

        return {
            document: {
                schema_version: 1,
                scene_uuid: String(sceneId),
                objects: graphPart.objects,
                graphs: graphPart.graphs,
                // store scene/render-related state here if needed
                // scene_snapshot: scenePart.snapshot,
                // asset_refs: ...
            },
        };
    }
}
