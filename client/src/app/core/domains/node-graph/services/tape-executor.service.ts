import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { NodeGraphDomain, NONE, WasmDataType } from '@core/domains/node-graph/types/node-graph.types';
import { ViewportExecutionContextService } from '@core/workspace/services/viewport-context.service';
import { GraphSessionService } from './graph-session.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { WasmSceneApiService } from '@services/core/wasm/api/wasm-scene-api.service';
import { WasmGraphApiService } from '@services/core/wasm/api/wasm-graph-api.service';
import {
    FlatEndpoint,
    FlattenedExecutionGraph,
    GraphFlatteningService,
} from '@core/domains/node-graph/services/graph-flattening.service';
import { SceneLoadStateService } from '@services/scene/scene-load-state.service';

export type ExecTrigger = 'topology' | 'value' | 'selection';
export type ExecSource = 'graph' | 'viewport';

type CompileCache = {
    key: string;
    bundleHash: string;
    displayNodeId: number | null;
};

/**
 * Snapshot of the most recently successful execution graph.
 *
 * This is intentionally separate from CompileCache because document
 * changes may invalidate the cache while the previous runtime mapping
 * remains useful for checking whether an input patch is safe.
 */
type ExecutionSnapshot = {
    key: string;
    domain: NodeGraphDomain;
    rootGraphKey: string;
    payloadHash: string;
    displayNodeId: number | null;
    flattened: FlattenedExecutionGraph;
};

@Injectable()
export class TapeExecutorService {
    private readonly wasmGraphApiService = inject(WasmGraphApiService);
    private readonly wasmSceneApiService = inject(WasmSceneApiService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly graphFlatteningService = inject(GraphFlatteningService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly viewportContextService = inject(ViewportExecutionContextService);
    private readonly sceneLoadStateService = inject(SceneLoadStateService);

    private cache: CompileCache | null = null;

    private lastSuccessful: ExecutionSnapshot | null = null;

    /**
     * This remains the authoring graph's display node ID.
     * The runtime ID is resolved by GraphFlatteningService.
     */
    readonly displayNodeId = computed<number | null>(() => {
        return this.graphSessionService.currentGraph.displayNodeId;
    });

    constructor() {
        /**
         * Document mutations invalidate the compile cache.
         *
         * Keep lastSuccessful separately so patchAndRun can determine
         * whether a value-only patch can safely target the current tape.
         */
        effect(() => {
            this.graphCoreService.documentVersion();

            untracked(() => {
                this.invalidate();
            });
        });

        effect(() => {
            const nodeId = this.graphSessionService.lastCreatedNodeId();

            if (nodeId === null) {
                return;
            }

            untracked(() => {
                if (this.graphSessionService.currentDomain() !== 'Geometry') {
                    // Persist the authoring ID. Execution resolves its
                    // flattened counterpart after compilation.
                    this.graphSessionService.setDisplayNode(nodeId);
                }

                void this.execute('topology');
            });
        });

        let handledLoadRevision = this.sceneLoadStateService.loadRevision();

        effect(() => {
            const revision = this.sceneLoadStateService.loadRevision();

            if (revision === handledLoadRevision) {
                return;
            }

            handledLoadRevision = revision;

            untracked(() => {
                void this.execute('topology', 'viewport');
            });
        });
    }

    /**
     * Update the authoring graph's display target.
     * The runtime receives the remapped ID after execution compilation.
     */
    setDisplayNode(nodeId: number | null): void {
        const changed = this.graphSessionService.setDisplayNode(nodeId);

        if (!changed) {
            return;
        }

        void this.execute('topology');
    }

    clearDisplayNode(): void {
        this.setDisplayNode(null);
    }

    isDisplayNode(nodeId: number): boolean {
        return this.displayNodeId() === nodeId;
    }

    getDisplayNode(): number | null {
        return this.displayNodeId();
    }

    private buildFlattenedExecutionGraph(domain: NodeGraphDomain, rootGraphKey: string): FlattenedExecutionGraph {
        return this.graphFlatteningService.flatten(
            domain,
            rootGraphKey,
            (graphDomain, graphKey) => this.graphCoreService.getGraphForObject(graphDomain, graphKey),
            (nodeDefId) => this.resolveDefId(nodeDefId),
        );
    }

    /**
     * Resolve the outermost graph for the active graph/object.
     */
    private resolveRootGraphKey(domain: NodeGraphDomain, startingGraphKey: string): string {
        let graphKey = startingGraphKey;
        const visited = new Set<string>();

        while (true) {
            if (visited.has(graphKey)) {
                throw new Error(`[TapeExecutor] Cyclic parent graph chain at ${domain}/${graphKey}`);
            }

            visited.add(graphKey);

            const graph = this.graphCoreService.getGraphForObject(domain, graphKey);

            if (!graph) {
                throw new Error(`[TapeExecutor] Graph not found while resolving root: ${domain}/${graphKey}`);
            }

            const parentGraphId = graph.parentGraphId;

            if (!parentGraphId) {
                return graphKey;
            }

            const parentGraph = this.graphCoreService.getGraphForObject(domain, parentGraphId);

            if (!parentGraph) {
                throw new Error(`[TapeExecutor] Parent graph ${domain}/${parentGraphId} not found`);
            }

            graphKey = parentGraphId;
        }
    }

    async execute(trigger: ExecTrigger, source: ExecSource = 'graph'): Promise<boolean> {
        if (this.sceneLoadStateService.active() || !this.wasmLoaderService.isInitialized()) {
            return false;
        }

        const { domain, uuid: contextGraphKey } = this.resolveExecutionContext(source);

        if (!contextGraphKey) {
            return false;
        }

        let rootGraphKey: string;
        let flattened: FlattenedExecutionGraph;

        try {
            rootGraphKey = this.resolveRootGraphKey(domain, contextGraphKey);

            const rootGraph = this.graphCoreService.getGraphForObject(domain, rootGraphKey);

            if (!rootGraph) {
                throw new Error(`[TapeExecutor] Root graph not found: ${domain}/${rootGraphKey}`);
            }

            flattened = this.buildFlattenedExecutionGraph(domain, rootGraphKey);
        } catch (error) {
            console.error('[TapeExecutor] Failed to flatten execution graph', error);

            return false;
        }

        const payloadJson = JSON.stringify(flattened.payload);
        const bundleHash = this.hashExecutionPayload(payloadJson);
        const rootDisplayNodeId = flattened.displayNodeId;
        const key = `${domain}:${rootGraphKey}`;

        const needsCompile =
            trigger === 'topology' ||
            !this.cache ||
            this.cache.key !== key ||
            this.cache.bundleHash !== bundleHash ||
            this.cache.displayNodeId !== rootDisplayNodeId;

        if (needsCompile && !this.compile(payloadJson)) {
            return false;
        }

        this.cache = {
            key,
            bundleHash,
            displayNodeId: rootDisplayNodeId,
        };

        this.lastSuccessful = {
            key,
            domain,
            rootGraphKey,
            payloadHash: bundleHash,
            displayNodeId: rootDisplayNodeId,
            flattened,
        };

        /**
         * The scene API must receive the flattened execution ID, not
         * the authoring graph's local node ID.
         *
         * NONE clears the runtime display target.
         */
        try {
            this.wasmSceneApiService.setDisplayNode(rootDisplayNodeId ?? NONE);
        } catch (error) {
            console.error('[TapeExecutor] Failed to update runtime display node', error);

            return false;
        }

        this.run();

        return true;
    }

    /**
     * Patch a value only when the latest graph differs from the last
     * successful execution in the value at this one input.
     *
     * If topology, metadata, connections, the display target, or other
     * input values changed, fall back to a complete compilation.
     */
    async patchAndRun(nodeId: number, port: number, value: unknown): Promise<void> {
        if (this.sceneLoadStateService.active() || !this.wasmLoaderService.isInitialized()) {
            return;
        }

        const domain = this.graphSessionService.currentDomain();
        const activeGraphKey = this.graphSessionService.currentObjectUuid();

        if (!activeGraphKey) {
            return;
        }

        const graph = this.graphCoreService.getGraphForObject(domain, activeGraphKey);

        if (!graph) {
            return;
        }

        let rootGraphKey: string;
        let current: FlattenedExecutionGraph;

        try {
            rootGraphKey = this.resolveRootGraphKey(domain, activeGraphKey);

            current = this.buildFlattenedExecutionGraph(domain, rootGraphKey);
        } catch (error) {
            console.error('[TapeExecutor] Could not prepare graph for patching', error);

            await this.execute('topology');
            return;
        }

        const endpoint = current.inputEndpointsByGraph.get(activeGraphKey)?.get(nodeId)?.get(port);

        /**
         * Missing mapping means the input is connected, was tree-shaken,
         * or cannot be resolved for runtime patching. Re-evaluate through
         * the standard execution path rather than guessing an ID.
         */
        if (!endpoint) {
            await this.execute('value');
            return;
        }

        const previous = this.lastSuccessful;
        const key = `${domain}:${rootGraphKey}`;

        if (
            !previous ||
            previous.key !== key ||
            previous.displayNodeId !== current.displayNodeId ||
            previous.domain !== domain ||
            previous.rootGraphKey !== rootGraphKey
        ) {
            await this.execute('topology');
            return;
        }

        /**
         * The signature ignores only the value at the target endpoint.
         * Everything else must still match the compiled payload.
         */
        const previousSignature = this.payloadSignatureExceptInput(previous.flattened, endpoint);

        const currentSignature = this.payloadSignatureExceptInput(current, endpoint);

        if (previousSignature !== currentSignature) {
            await this.execute('topology');
            return;
        }

        const authoringNode = graph.nodes.get(nodeId);
        const inputType = authoringNode?.inputs[port]?.type as WasmDataType | undefined;

        const coercedValue = this.coerceValue(value, inputType);

        let patched: boolean;

        try {
            patched = this.wasmGraphApiService.patchNodeValue(
                endpoint.nodeId,
                endpoint.port,
                JSON.stringify(coercedValue),
            );
        } catch (error) {
            console.error('[TapeExecutor] patch_node_value failed', error);

            await this.execute('topology');
            return;
        }

        if (!patched) {
            await this.execute('topology');
            return;
        }

        const payloadJson = JSON.stringify(current.payload);
        const payloadHash = this.hashExecutionPayload(payloadJson);

        /**
         * The runtime has now received the one changed value.
         * Update the snapshot so subsequent patches compare against
         * the actual current payload rather than an older value.
         */
        this.cache = {
            key,
            bundleHash: payloadHash,
            displayNodeId: current.displayNodeId,
        };

        this.lastSuccessful = {
            key,
            domain,
            rootGraphKey,
            payloadHash,
            displayNodeId: current.displayNodeId,
            flattened: current,
        };

        this.run();
    }

    invalidate(): void {
        this.cache = null;
    }

    private compile(payloadJson: string): boolean {
        try {
            this.wasmGraphApiService.compileGraph(payloadJson);
            return true;
        } catch (error) {
            console.error('[TapeExecutor] compile_graph failed', error);

            return false;
        }
    }

    private run(): void {
        const viewportId = this.viewportContextService.getViewportId();

        try {
            this.wasmGraphApiService.runTape(viewportId);
        } catch (error) {
            console.error('[TapeExecutor] run_tape failed', error);
        }
    }

    /**
     * Create a comparison signature that ignores only one input value.
     *
     * The target port receives a marker even if the input was omitted
     * from the serialized literal list. This allows a value-only change
     * from absent -> present to be considered for patching.
     */
    private payloadSignatureExceptInput(flattened: FlattenedExecutionGraph, target: FlatEndpoint): string {
        const nodes = flattened.payload.nodes.map((node) => {
            const inputs: [number, unknown][] = [];

            for (const input of node.inputs) {
                if (node.id === target.nodeId && input.port === target.port) {
                    continue;
                }

                inputs.push([input.port, input.value]);
            }

            if (node.id === target.nodeId) {
                inputs.push([target.port, '__PATCH_TARGET_VALUE__']);
            }

            inputs.sort((a, b) => a[0] - b[0]);

            return {
                id: node.id,
                def_id: node.def_id,
                metadata: node.metadata ?? null,
                scope: node.scope ?? null,
                inputs,
            };
        });

        return JSON.stringify({
            nodes,
            connections: flattened.payload.connections,
            scopes: flattened.payload.scopes,
            displayNodeId: flattened.displayNodeId,
        });
    }

    private hashExecutionPayload(payload: string): string {
        // FNV-1a 32-bit; this is a cache key, not a security hash.
        let hash = 0x811c9dc5;

        for (let i = 0; i < payload.length; i++) {
            // eslint-disable-next-line no-bitwise
            hash = Math.imul(hash ^ payload.charCodeAt(i), 0x01000193) >>> 0;
        }

        return hash.toString(36);
    }

    private resolveExecutionContext(source: ExecSource): {
        domain: NodeGraphDomain;
        uuid: string | null;
    } {
        if (source === 'viewport') {
            const domain: NodeGraphDomain = this.modeManagerService.isMode(Mode.EDIT) ? 'Modeling' : 'Geometry';

            if (domain === 'Geometry') {
                return {
                    domain,
                    uuid: this.graphCoreService.GLOBAL_GEOMETRY_ID,
                };
            }

            const selectedNodeId = this.objectSelectionService.getSelectedNodeId();

            if (selectedNodeId === NONE) {
                return {
                    domain,
                    uuid: null,
                };
            }

            const uuid = this.graphCoreService.getNodeUuidById(selectedNodeId);

            if (!uuid) {
                console.warn('[TapeExecutor] Selected viewport node has no graph UUID', selectedNodeId);

                return {
                    domain,
                    uuid: null,
                };
            }

            return {
                domain,
                uuid,
            };
        }

        const domain = this.graphSessionService.currentDomain();

        return {
            domain,
            uuid: this.resolveObjectUuid(domain),
        };
    }

    private coerceValue(value: unknown, type: WasmDataType | undefined): unknown {
        switch (type) {
            case WasmDataType.Float:
                return Number(value);

            case WasmDataType.Int:
                return Math.trunc(Number(value));

            case WasmDataType.Bool:
                return value === true || value === 'true' || value === 1;

            case WasmDataType.Vec3:
                return Array.isArray(value) ? value.map(Number) : [0, 0, 0];

            default:
                return value;
        }
    }

    private resolveObjectUuid(domain: NodeGraphDomain): string | null {
        if (domain === 'Geometry') {
            return this.graphCoreService.GLOBAL_GEOMETRY_ID;
        }

        return this.graphSessionService.currentObjectUuid();
    }

    private resolveDefId(nodeDefId: string): number {
        const id = Number(nodeDefId);

        return Number.isFinite(id) && id > 0 ? id : 0;
    }
}
