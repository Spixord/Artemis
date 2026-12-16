import { computed, DestroyRef, inject, Injectable, NgZone, signal } from '@angular/core';

import { NodeKind, SceneOutlinerNode } from '@core/domains/node-graph/types/node-graph.types';

import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmSceneApiService } from '@services/core/wasm/api/wasm-scene-api.service';

const KIND_ICON: Record<NodeKind, string> = {
    collection: 'lucideFolder',
    object: 'lucideBox',
    mesh: 'lucideShapes',
    material: 'lucidePaintBucket',
};

@Injectable({
    providedIn: 'root',
})
export class SceneOutlinerService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmSceneApiService = inject(WasmSceneApiService);
    private readonly ngZone = inject(NgZone);

    /** Flat pre-order rows straight from Rust; `depth` encodes the hierarchy. */
    private readonly _nodes = signal<readonly SceneOutlinerNode[]>([]);
    readonly nodes = this._nodes.asReadonly();

    private readonly _revision = signal(-1);
    readonly revision = this._revision.asReadonly();

    /** Collapsed rather than expanded, so new collections/objects show their children by default. */
    private readonly _collapsedKeys = signal<ReadonlySet<string>>(new Set());
    private readonly _selectedKeys = signal<ReadonlySet<string>>(new Set());

    private readonly _search = signal('');
    readonly search = this._search.asReadonly();

    private readonly nodesByKey = computed(
        () => new Map(this._nodes().map((node): [string, SceneOutlinerNode] => [node.key, node])),
    );

    readonly visibleNodes = computed(() => {
        const nodes = this._nodes();
        const query = this._search().trim().toLocaleLowerCase();

        return query ? this.filterByQuery(nodes, query) : this.dropCollapsed(nodes, this._collapsedKeys());
    });

    constructor() {
        let frame = 0;
        let busy = false;

        const poll = (): void => {
            if (!busy && this.wasmLoaderService.isInitialized()) {
                busy = true;

                this.sync(false)
                    .catch((error) => console.error('Scene outliner sync failed', error))
                    .finally(() => (busy = false));
            }

            frame = requestAnimationFrame(poll);
        };

        this.ngZone.runOutsideAngular(() => {
            frame = requestAnimationFrame(poll);
        });

        inject(DestroyRef).onDestroy(() => cancelAnimationFrame(frame));
    }

    /*
     * ----------------------------------------------------------------------
     * Snapshot
     * ----------------------------------------------------------------------
     */

    async refresh(force = false, knownRevision?: number): Promise<void> {
        await this.wasmLoaderService.ready();
        await this.sync(force, knownRevision);
    }

    private async sync(force: boolean, knownRevision?: number): Promise<void> {
        const revision = knownRevision ?? Number(await this.wasmSceneApiService.getSceneOutlinerRevision());

        if (!force && revision === this._revision()) {
            return;
        }

        const snapshot = await this.wasmSceneApiService.getSceneOutlinerSnapshot();

        this.ngZone.run(() => this.apply(revision, snapshot));
    }

    private apply(revision: number, snapshot: string): void {
        this._revision.set(revision);

        const parsed: unknown = JSON.parse(snapshot);

        if (!Array.isArray(parsed)) {
            console.error('Scene outliner snapshot is not an array', parsed);
            return;
        }

        const nodes = parsed as SceneOutlinerNode[];
        const keys = new Set(nodes.map((node) => node.key));

        this._nodes.set(nodes);
        this._selectedKeys.update((selected) => new Set([...selected].filter((key) => keys.has(key))));
    }

    refreshIfRevisionChanged(knownRevision?: number): Promise<void> {
        return this.refresh(false, knownRevision);
    }

    /*
     * ----------------------------------------------------------------------
     * Visible rows (single pass over the pre-order list)
     * ----------------------------------------------------------------------
     */

    private dropCollapsed(nodes: readonly SceneOutlinerNode[], collapsed: ReadonlySet<string>): SceneOutlinerNode[] {
        const out: SceneOutlinerNode[] = [];
        let hiddenBelowDepth = Infinity;

        for (const node of nodes) {
            if (node.depth > hiddenBelowDepth) {
                continue;
            }

            hiddenBelowDepth = Infinity;
            out.push(node);

            if (collapsed.has(node.key)) {
                hiddenBelowDepth = node.depth;
            }
        }

        return out;
    }

    /** Matches plus their ancestors; collapse state is ignored while searching. */
    private filterByQuery(nodes: readonly SceneOutlinerNode[], query: string): SceneOutlinerNode[] {
        const keep = new Array<boolean>(nodes.length).fill(false);

        // path[d] = index of the latest row at depth d, i.e. the ancestor chain of the current row.
        const path: number[] = [];

        nodes.forEach((node, index) => {
            path[node.depth] = index;

            if (node.name.toLocaleLowerCase().includes(query) || node.kind.includes(query)) {
                for (let depth = 0; depth <= node.depth; depth++) {
                    keep[path[depth]] = true;
                }
            }
        });

        return nodes.filter((_, index) => keep[index]);
    }

    /*
     * ----------------------------------------------------------------------
     * Expansion / search / selection
     * ----------------------------------------------------------------------
     */

    isExpanded(node: SceneOutlinerNode): boolean {
        return !this._collapsedKeys().has(node.key);
    }

    toggleExpanded(node: SceneOutlinerNode): void {
        if (node.childCount === 0) {
            return;
        }

        this._collapsedKeys.update((keys) => {
            const next = new Set(keys);

            if (!next.delete(node.key)) {
                next.add(node.key);
            }

            return next;
        });
    }

    expandAll(): void {
        this._collapsedKeys.set(new Set());
    }

    collapseAll(): void {
        this._collapsedKeys.set(
            new Set(
                this._nodes()
                    .filter((node) => node.childCount > 0)
                    .map((node) => node.key),
            ),
        );
    }

    setSearch(value: string): void {
        this._search.set(value);
    }

    clearSearch(): void {
        this._search.set('');
    }

    isSelected(node: SceneOutlinerNode): boolean {
        return this._selectedKeys().has(node.key);
    }

    select(node: SceneOutlinerNode, additive = false): void {
        const next = new Set(additive ? this._selectedKeys() : []);

        if (additive && next.has(node.key)) {
            next.delete(node.key);
        } else {
            next.add(node.key);
        }

        this._selectedKeys.set(next);
    }

    clearSelection(): void {
        this._selectedKeys.set(new Set());
    }

    /*
     * ----------------------------------------------------------------------
     * Scene mutations (WASM side not wired yet)
     * ----------------------------------------------------------------------
     */

    async toggleVisibility(node: SceneOutlinerNode): Promise<void> {
        if (node.kind === 'mesh') {
            return;
        }

        // TODO: wasm set_scene_entity_visible(node.kind, node.id, !node.visible)
        await this.refresh(true);
    }

    async reparent(node: SceneOutlinerNode, parent: SceneOutlinerNode | null): Promise<void> {
        // Objects and collections move; only collections can be parents.
        // Cycle checks live in SceneEntityPool::set_parent.
        if (node.kind === 'mesh' || (parent && (parent.kind !== 'collection' || parent.key === node.key))) {
            return;
        }

        // TODO: wasm set_scene_entity_parent(node.kind, node.id, parent?.id ?? null)
        await this.refresh(true);
    }

    /*
     * ----------------------------------------------------------------------
     * Lookups / presentation
     * ----------------------------------------------------------------------
     */

    getNode(key: string): SceneOutlinerNode | undefined {
        return this.nodesByKey().get(key);
    }

    getNodeIcon(node: SceneOutlinerNode): string {
        return KIND_ICON[node.kind];
    }
}
