import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface NodeEditorViewState {
  isDocked: boolean;
  width: number;
  height: number;
  position: { x: number; y: number };
}

@Injectable({
  providedIn: 'root',
})
export class NodeEditorStateService {
  private viewState$ = new BehaviorSubject<NodeEditorViewState>({
    isDocked: true,
    width: 0,
    height: 0,
    position: { x: 0, y: 0 },
  });

  getViewState$() {
    return this.viewState$.asObservable();
  }

  updateViewState(state: Partial<NodeEditorViewState>) {
    this.viewState$.next({ ...this.viewState$.value, ...state });
  }

  resetViewState() {
    this.viewState$.next({
      isDocked: true,
      width: 0,
      height: 0,
      position: { x: 0, y: 0 },
    });
  }
}
