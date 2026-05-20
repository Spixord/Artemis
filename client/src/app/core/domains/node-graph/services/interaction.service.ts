import { computed, Injectable, signal } from '@angular/core';
import {
    ConnectionPreviewInfo,
    ConnectionSnapTarget,
    ConnectionStartInfo,
    InteractionState,
} from '@core/domains/node-graph/types/node-graph.types';

const initialInteractionState: InteractionState = {
    isConnecting: false,
    isPanning: false,
    connectionStart: null,
    connectionPreview: null,
    selectedConnectionId: null,
    snapTarget: null,
};

@Injectable({ providedIn: 'root' })
export class InteractionService {
    private readonly _state = signal<InteractionState>(initialInteractionState);

    readonly state = this._state.asReadonly();

    readonly isConnecting = computed(() => this._state().isConnecting);
    readonly isPanning = computed(() => this._state().isPanning);
    readonly connectionStart = computed(() => this._state().connectionStart);
    readonly connectionPreview = computed(() => this._state().connectionPreview);
    readonly selectedConnectionId = computed(() => this._state().selectedConnectionId);
    readonly snapTarget = computed(() => this._state().snapTarget);

    get current(): InteractionState {
        return this._state();
    }

    private patch(patch: Partial<InteractionState>): void {
        this._state.update((s) => ({ ...s, ...patch }));
    }

    startConnection(socketInfo: ConnectionStartInfo): void {
        this.patch({
            isConnecting: true,
            connectionStart: socketInfo,
            connectionPreview: null,
            selectedConnectionId: null,
            snapTarget: null,
        });
    }

    updateConnectionPreview(preview: ConnectionPreviewInfo | null): void {
        this.patch({ connectionPreview: preview });
    }

    setSnapTarget(target: ConnectionSnapTarget | null): void {
        this.patch({ snapTarget: target });
    }

    finishConnection(): void {
        this.patch({
            isConnecting: false,
            connectionStart: null,
            connectionPreview: null,
            snapTarget: null,
        });
    }

    cancelConnection(): void {
        this.finishConnection();
    }

    startPanning(): void {
        this.patch({ isPanning: true });
    }

    stopPanning(): void {
        this.patch({ isPanning: false });
    }

    selectConnection(connectionId: number | null): void {
        this.patch({ selectedConnectionId: connectionId });
    }

    reset(): void {
        this._state.set(initialInteractionState);
    }
}
