import {inject, Injectable} from '@angular/core';
import {MaterialXShaderService} from '@core/domains/materialx/services/materialx-shader.service';
import {ViewportShadingService} from '@services/viewport-shading.service';
import {ShaderBallUtilsService} from '@core/domains/materialx/services/shader-ball-utils.service';
import {MaterialXNodeOperationsService} from './materialx-node-operations.service';
import {SceneCoreService} from '@core/services/scene/scene-core.service';
import * as THREE from 'three/webgpu';
import {MaterialXUniformService} from '@core/domains/materialx/services/materialx-uniforms.service';
import {NodeGraph} from '@core/domains/node-graph/types/node-graph.types';
import {GraphCoreService} from '@core/domains/node-graph/services/graph-core.service';

@Injectable({
    providedIn: 'root',
})
export class ShaderIntegrationService {
    private readonly materialXUniformService = inject(MaterialXUniformService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly viewportShadingService = inject(ViewportShadingService);
    private readonly shaderBallUtilsService = inject(ShaderBallUtilsService);
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);
    private readonly graphCoreService = inject(GraphCoreService);

    private lastUniformUpdate = 0;
    private uniformUpdateCache = new Map<string, any>();
    private materialNodeCache = new Set<number>();
    private uniformLocationCache = new Map<string, string>();
    private materialConnectivityCache = new Map<number, boolean>();
    private cacheValid = false;

    updateUniformValueDirectly(obj: THREE.Mesh, nodeId: number, inputName: string, value: any, type: string): void {
        // Update the MaterialX document first
        this.materialXNodeService.updateNodeInputValue(nodeId, inputName, value, type);

        this.updateUniformsDirectlyIfConnectedToMaterial(obj, nodeId, inputName, value, type);
    }

    private shouldUpdateUniforms(): boolean {
        const now = performance.now();
        if (now - this.lastUniformUpdate < 16) {
            return false;
        }

        this.lastUniformUpdate = now;
        return true;
    }

    private updateMaterialUniforms(
        material: THREE.NodeMaterial,
        nodeId: number,
        inputName: string,
        value: any,
        type: string,
    ): boolean {
        const args = material?.userData?.['mxArgs'];
        if (!args) {
            return false;
        }

        const cacheKey = `${inputName}_${nodeId}`;
        let uniformName = this.uniformLocationCache.get(cacheKey);

        if (!uniformName) {
            uniformName = this.getShaderPortUniformName(nodeId, inputName);
            this.uniformLocationCache.set(cacheKey, uniformName);
        }

        const node = args[uniformName];
        if (node) {
            this.updateMaterialUniform(node, value, type);
            return true;
        }

        return false;
    }

    private getShaderPortUniformName(nodeId: number, inputName: string): string {
        const materialXNode = this.materialXNodeService.getMaterialXNodeInCurrentContext(nodeId);

        if (!materialXNode) {
            return inputName;
        }

        const nodeName = materialXNode.getName();
        const currentObjectUuid = this.graphCoreService.currentObjectUuid;
        let searchPath = `${nodeName}/${inputName}`;

        if (currentObjectUuid && currentObjectUuid.endsWith('_subgraph')) {
            const parentNodeId = Number(currentObjectUuid.replace('_subgraph', ''));
            const parentNodeGraph = this.materialXNodeService.getNodeMap.get(parentNodeId);

            if (parentNodeGraph) {
                const nodeGraphName = parentNodeGraph.getName();
                searchPath = `${nodeGraphName}/${nodeName}/${inputName}`;
            }
        }

        const uniformName = this.materialXUniformService.getUniformNameCache.get(searchPath);

        return uniformName ? uniformName : inputName;
    }

    private updateUniformsDirectlyIfConnectedToMaterial(
        selectedObject: THREE.Mesh,
        nodeId: number,
        inputName: string,
        value: any,
        type: string,
    ): void {
        if (!this.shouldUpdateUniforms()) {
            return;
        }

        const cacheKey = `${nodeId}_${inputName}`;
        const cachedValue = this.uniformUpdateCache.get(cacheKey);

        if (cachedValue === value) {
            return;
        }

        this.uniformUpdateCache.set(cacheKey, value);

        const connectedMaterialId = this.getConnectedMaterialId(nodeId);

        if (!connectedMaterialId) {
            return;
        }

        if (selectedObject && type === 'filename') {
            this.materialXShaderService.updateShaderForGeometry(
                selectedObject,
                this.viewportShadingService.currentMode,
            );
            return;
        }

        // Handle shader ball case when no real object is selected
        if (!selectedObject || selectedObject.uuid === 'shaderball_default') {
            this.updateShaderBallUniforms(nodeId, inputName, value, type);
            return;
        }

        if (!(selectedObject instanceof THREE.Mesh) || !selectedObject.material) {
            return;
        }

        const material =
            this.viewportShadingService.currentMode === 'material'
                ? (selectedObject.material as THREE.NodeMaterial)
                : (selectedObject.userData['MaterialX'] as THREE.NodeMaterial);

        if (this.updateMaterialUniforms(material, nodeId, inputName, value, type)) {
            this.updateMaterialCache(connectedMaterialId, material);
            this.sceneCoreService.render();
        }

        this.updateShaderBallUniforms(nodeId, inputName, value, type);
    }

    private updateMaterialCache(materialId: number, material: THREE.NodeMaterial): void {
        const cachedMaterial = this.materialXShaderService.materialXCache.get(String(materialId));
        const sourceArgs = material.userData?.['mxArgs'];
        const cachedArgs = cachedMaterial?.userData?.['mxArgs'];
        if (!sourceArgs || !cachedArgs) {
            return;
        }
        Object.keys(sourceArgs).forEach((key) => {
            if (cachedArgs[key]) {
                cachedArgs[key].value = sourceArgs[key].value;
            }
        });
    }

    updateShaderBallUniforms(nodeId: number, inputName: string, value: any, type: string): void {
        const child = this.materialXShaderService.shaderBall;
        if (child instanceof THREE.Mesh && child.material instanceof THREE.NodeMaterial) {
            if (this.updateMaterialUniforms(child.material, nodeId, inputName, value, type)) {
                this.shaderBallUtilsService.render();
                console.log(child.material);
            }
        }
    }

    private getConnectedMaterialId(nodeId: number): number | null {
        let nodeToCheck = nodeId;

        const currentObjectUuid = this.graphCoreService.currentObjectUuid;
        if (currentObjectUuid && currentObjectUuid.endsWith('_subgraph')) {
            nodeToCheck = Number(currentObjectUuid.replace('_subgraph', ''));
        }

        if (this.materialNodeCache.has(nodeToCheck)) {
            return nodeToCheck;
        }

        return this.isNodeConnectedToMaterial(nodeToCheck) ? nodeToCheck : null;
    }

    wasConnectedToMaterialBeforeDisconnect(connectionId: number): boolean {
        const graph = this.graphCoreService.currentGraph;
        const connection = graph.connections.get(connectionId);

        if (!connection) {
            return false;
        }

        return this.isNodeConnectedToMaterial(connection.fromNodeId);
    }

    private buildMaterialConnectivityCache(): void {
        this.materialConnectivityCache.clear();
        let graph: NodeGraph;
        if (this.graphCoreService.isInSubgraph) {
            const parentGraph = this.graphCoreService.getParentGraph();
            graph = parentGraph || this.graphCoreService.currentGraph;
        } else {
            graph = this.graphCoreService.currentGraph;
        }

        const nodeMap = this.materialXNodeService.getNodeMap;

        // Find all material nodes first
        const materialNodes = new Set<number>();
        for (const [nodeId] of graph.nodes) {
            const materialXNode = nodeMap.get(nodeId);
            if (materialXNode?.getType() === 'material') {
                materialNodes.add(nodeId);
            }
        }

        // Reverse BFS from all material nodes to mark connected nodes
        const visited = new Set<number>();
        const queue = Array.from(materialNodes);

        // Mark all material nodes as connected
        materialNodes.forEach((nodeId) => {
            this.materialConnectivityCache.set(nodeId, true);
            visited.add(nodeId);
        });

        while (queue.length > 0) {
            const currentNodeId = queue.shift()!;

            // Find all nodes that connect TO this node (reverse direction)
            graph.connections.forEach((conn) => {
                if (conn.toNodeId === currentNodeId && !visited.has(conn.fromNodeId)) {
                    visited.add(conn.fromNodeId);
                    this.materialConnectivityCache.set(conn.fromNodeId, true);
                    queue.push(conn.fromNodeId);
                }
            });
        }

        // Mark unvisited nodes as not connected
        for (const [nodeId] of graph.nodes) {
            if (!this.materialConnectivityCache.has(nodeId)) {
                this.materialConnectivityCache.set(nodeId, false);
            }
        }
    }

    isNodeConnectedToMaterial(nodeId: number): boolean {
        if (!this.cacheValid) {
            this.buildMaterialConnectivityCache();
            this.cacheValid = true;
        }
        return this.materialConnectivityCache.get(nodeId) || false;
    }

    invalidateConnectivityCache(): void {
        this.cacheValid = false;
    }

    private updateMaterialUniform(node: any, value: any, type: string): void {
        switch (type) {
            case 'float':
            case 'integer':
            case 'boolean':
            case 'string':
                node.value = value?.uniformValue ?? value;
                break;
            case 'vector2':
            case 'vector3':
            case 'vector4':
            case 'color3':
            case 'color4':
                if (Array.isArray(value)) {
                    if (Array.isArray(node.value)) {
                        node.value.splice(0, node.value.length, ...value);
                    } else if (node.value?.fromArray) {
                        node.value.fromArray(value);
                    } else {
                        node.value = value;
                    }
                }
                break;
        }
    }

    invalidateMaterialNodeCache(nodeId?: number): void {
        if (nodeId) {
            this.materialNodeCache.delete(nodeId);
        } else {
            this.materialNodeCache.clear();
        }
    }

    invalidateUniformCache(nodeId?: number): void {
        if (nodeId) {
            const keysToDelete = Array.from(this.uniformLocationCache.keys()).filter((key) =>
                key.startsWith(`${nodeId}_`),
            );
            keysToDelete.forEach((key) => this.uniformLocationCache.delete(key));
        } else {
            this.uniformLocationCache.clear();
        }
    }

    clearCaches(): void {
        this.materialNodeCache.clear();
        this.uniformLocationCache.clear();
        this.uniformUpdateCache?.clear();
    }
}
