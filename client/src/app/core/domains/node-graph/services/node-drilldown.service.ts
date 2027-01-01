import { computed, Injectable, signal } from '@angular/core';
import { NodeGraphDomain } from '../types/node-graph.types';

type DrillDownEntryBase = {
    label: string;
    domain: NodeGraphDomain;
    nodeUuid: string;
    nodeId?: number;
};

export type DrillDownEntry =
    /** Drill-down into an object's Modeling graph. */
    | (DrillDownEntryBase & { kind: 'object' })
    /** Drill-down into the subgraph owned by a `nodegraph` node. */
    | (DrillDownEntryBase & { kind: 'subgraph'; graphKey: string });

@Injectable({ providedIn: 'root' })
export class NodeDrillDownService {
    private readonly _stack = signal<DrillDownEntry[]>([]);

    readonly stack = computed(() => this._stack());
    readonly isNested = computed(() => this._stack().length > 0);
    readonly current = computed(() => {
        const s = this._stack();
        return s.length > 0 ? s[s.length - 1] : null;
    });

    push(entry: DrillDownEntry): void {
        this._stack.update((s) => {
            return [...s, entry];
        });
    }

    pop(): DrillDownEntry | null {
        const s = this._stack();
        if (s.length === 0) {
            return null;
        }
        const popped = s[s.length - 1];
        this._stack.update((prev) => prev.slice(0, -1));
        return popped;
    }

    clear(): void {
        this._stack.set([]);
    }

    popTo(index: number): DrillDownEntry | null {
        const s = this._stack();
        if (index < 0 || index >= s.length) {
            return null;
        }
        this._stack.set(s.slice(0, index + 1));
        return s[index];
    }

    /**
     * Drops the innermost object entry and everything after it.
     * Returns false when the path does not pass through an object.
     */
    leaveObject(): boolean {
        const index = this._stack()
            .map((entry) => entry.kind)
            .lastIndexOf('object');

        if (index < 0) {
            return false;
        }

        this._stack.update((s) => s.slice(0, index));

        return true;
    }

    /** Returns the root entry (index 0), or null if at root. */
    get root(): DrillDownEntry | null {
        const s = this._stack();
        return s.length > 0 ? s[0] : null;
    }
}
