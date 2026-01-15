import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class VisibilityService {
  visible: any = {
    sideBar: {
      left: 'leftSideBar',
      right: 'rightSideBar',
    },
    workspace: {
      nodeEditor: {
        editor: 'nodeEditor',
        dock: 'nodeEditorDock',
        sideBar: 'nodeEditorSideBar',
        showShaderBall: 'nodeEditorShaderBall',
      },
    },
  };
  private visibilityMap = new Map<string, BehaviorSubject<boolean>>();

  // Register an item with an initial visibility state
  register(id: string, isVisible = false): void {
    if (!this.visibilityMap.has(id)) {
      this.visibilityMap.set(id, new BehaviorSubject<boolean>(isVisible));
    }
  }

  // Toggle the visibility of an item
  toggle(id: string): void {
    const subject = this.visibilityMap.get(id);
    if (subject) {
      subject.next(!subject.value);
    } else {
      console.warn(`ID ${id} not found. Please register it first.`);
    }
  }

  // Get the visibility as an observable (for async pipe in templates)
  visibility$(id: string): Observable<boolean> {
    if (!this.visibilityMap.has(id)) {
      this.register(id); // auto-register with default false
    }
    return this.visibilityMap.get(id)!.asObservable();
  }
}
