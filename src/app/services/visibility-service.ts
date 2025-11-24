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
        showHDRI: 'nodeEditorHDRI',
      },
    },
  };
  private visibilityMap: Map<string, BehaviorSubject<boolean>> = new Map();

  registerVisibility(): void {
    const items: [string, boolean?][] = [
      [this.visible.sideBar.left],
      [this.visible.sideBar.right],
      [this.visible.workspace.nodeEditor.editor],
      [this.visible.workspace.nodeEditor.dock, true],
      [this.visible.workspace.nodeEditor.sideBar, true],
      [this.visible.workspace.nodeEditor.showShaderBall, true],
      [this.visible.workspace.nodeEditor.showHDRI, false],
    ];

    items.forEach(([id, isVisible = false]) => this.register(id, isVisible));
  }

  // Register an item with an initial visibility state
  register(id: string, isVisible: boolean = false): void {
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

  // Set visibility explicitly
  setVisibility(id: string, isVisible: boolean): void {
    const subject = this.visibilityMap.get(id);
    if (subject) {
      subject.next(isVisible);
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

  // Get the current visibility snapshot (non-reactive)
  isVisible(id: string): boolean {
    return this.visibilityMap.get(id)?.value ?? false;
  }
}
