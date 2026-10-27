import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { AssetDependencyService } from './asset-dependency.service';
import { SerializationContext } from '@features/extensions/base-extension';
import { PersistedSceneDocument } from '@core/domains/node-graph/types/node-graph.types';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { SceneApiService } from '@services/scene/scene-api.service';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';

@Injectable({
    providedIn: 'root',
})
export class SceneSerializerService {
    private readonly assetDependency = inject(AssetDependencyService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly sceneApiService = inject(SceneApiService);
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);

    private static readonly SELECTION_CONTENT_TYPE = 'application/vnd.artemis.selection+u32le';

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

        const document: PersistedSceneDocument = {
            schema_version: 1,
            scene_uuid: String(sceneId),
            objects: graphPart.objects,
            graphs: graphPart.graphs,
        };

        await this.persistSelectionData(document);

        return {
            document,
        };
    }

    private encodeU32LE(values: Uint32Array): Uint8Array {
        const bytes = new Uint8Array(values.byteLength);
        const view = new DataView(bytes.buffer);

        for (let i = 0; i < values.length; i++) {
            view.setUint32(i * 4, values[i], true);
        }

        return bytes;
    }

    private async persistSelectionData(document: PersistedSceneDocument): Promise<void> {
        const selectionNodeIds = this.wasmSelectionApiService.getSelectionNodeIds();

        console.log(selectionNodeIds);
        if (selectionNodeIds.length === 0) {
            return;
        }

        const nodeByUuid = new Map<string, any>();

        for (const graph of document.graphs) {
            for (const node of graph.nodes) {
                nodeByUuid.set(node.uuid, node);
            }
        }

        for (let i = 0; i < selectionNodeIds.length; i++) {
            const runtimeNodeId = selectionNodeIds[i];

            const nodeUuid = this.graphCoreService.getNodeUuidById(runtimeNodeId);

            if (!nodeUuid) {
                console.warn('[SceneSerializer] Selection runtime node has no UUID', runtimeNodeId);
                continue;
            }

            const persistedNode = nodeByUuid.get(nodeUuid);

            if (!persistedNode) {
                console.warn('[SceneSerializer] Selection UUID not found in persisted document', nodeUuid);
                continue;
            }

            const indices = this.wasmSelectionApiService.getNodeSelectionIndices(runtimeNodeId);

            const elementType = this.wasmSelectionApiService.getNodeSelectionElementType(runtimeNodeId);

            const dataRefs = {
                ...(persistedNode.dataRefs ?? {}),
            };

            if (indices.length === 0) {
                delete dataRefs.selection;

                persistedNode.dataRefs = Object.keys(dataRefs).length > 0 ? dataRefs : undefined;

                continue;
            }

            const bytes = this.encodeU32LE(indices);

            const blob = await this.sceneApiService.uploadBinaryBlob(
                bytes,
                `selection-${nodeUuid}.bin`,
                SceneSerializerService.SELECTION_CONTENT_TYPE,
            );

            dataRefs.selection = {
                blobId: blob.blobId,
                size: blob.size,
                contentType: blob.contentType,
                metadata: {
                    version: 1,
                    encoding: 'u32le',
                    elementType,
                    count: indices.length,
                },
            };

            persistedNode.dataRefs = dataRefs;
        }
    }
}
