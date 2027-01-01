import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

interface PanelState {
  id: string;
  collapsed: boolean;
  activeTab?: string;
  width?: number;
  height?: number;
}

@Injectable()
export class PanelStateService {
  private panelsState = new BehaviorSubject<Map<string, PanelState>>(new Map());

  getPanelState(panelId: string): Observable<PanelState | undefined> {
    return new BehaviorSubject(this.panelsState.value.get(panelId));
  }

  updatePanelState(panelId: string, state: Partial<PanelState>): void {
    const currentStates = this.panelsState.value;
    const existingState = currentStates.get(panelId) || {
      id: panelId,
      collapsed: false,
    };

    currentStates.set(panelId, { ...existingState, ...state });
    this.panelsState.next(new Map(currentStates));
  }

  resetPanelState(panelId: string): void {
    const currentStates = this.panelsState.value;
    currentStates.delete(panelId);
    this.panelsState.next(new Map(currentStates));
  }
}
