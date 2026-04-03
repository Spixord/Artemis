import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  ConnectionPreviewInfo,
  ConnectionStartInfo,
  InteractionState,
} from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class InteractionService {
  private state$ = new BehaviorSubject<InteractionState>({
    isConnecting: false,
    isPanning: false,
    connectionStart: null,
    connectionPreview: null,
    selectedConnectionId: null,
  });

  readonly state = this.state$.asObservable();

  get current(): InteractionState {
    return this.state$.value;
  }

  startConnection(socketInfo: ConnectionStartInfo): void {
    this.state$.next({
      ...this.state$.value,
      isConnecting: true,
      connectionStart: socketInfo,
    });
  }

  updateConnectionPreview(preview: ConnectionPreviewInfo | null): void {
    this.state$.next({
      ...this.state$.value,
      connectionPreview: preview,
    });
  }

  finishConnection(): void {
    this.state$.next({
      ...this.state$.value,
      isConnecting: false,
      connectionStart: null,
      connectionPreview: null,
    });
  }

  cancelConnection(): void {
    this.finishConnection();
  }

  startPanning(): void {
    this.state$.next({
      ...this.state$.value,
      isPanning: true,
    });
  }

  stopPanning(): void {
    this.state$.next({
      ...this.state$.value,
      isPanning: false,
    });
  }

  // click on a path
  selectConnection(connectionId: number | null): void {
    this.state$.next({
      ...this.state$.value,
      selectedConnectionId: connectionId,
    });
  }

  reset(): void {
    this.state$.next({
      isConnecting: false,
      isPanning: false,
      connectionStart: null,
      connectionPreview: null,
      selectedConnectionId: null,
    });
  }
}
