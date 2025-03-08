import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

export interface KeyboardShortcutEvent {
  type: 'transform' | 'space' | 'delete' | 'reset';
  mode?: 'translate' | 'rotate' | 'scale' | 'local' | 'world';
}

@Injectable({
  providedIn: 'root',
})
export class KeyboardShortcutsService {
  private shortcutSubject = new Subject<KeyboardShortcutEvent>();
  public shortcuts$ = this.shortcutSubject.asObservable();

  constructor() {
    this.initKeyboardListeners();
  }

  private initKeyboardListeners(): void {
    document.addEventListener('keydown', (event) => {
      // Ignore if target is an input field
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      switch (event.key.toLowerCase()) {
        case 'g':
          // Translate mode
          this.shortcutSubject.next({ type: 'transform', mode: 'translate' });
          break;
        case 'r':
          // Rotate mode
          this.shortcutSubject.next({ type: 'transform', mode: 'rotate' });
          break;
        case 's':
          // Scale mode
          this.shortcutSubject.next({ type: 'transform', mode: 'scale' });
          break;
        case 'space':
          // Toggle local/world space
          this.shortcutSubject.next({ type: 'space' });
          event.preventDefault(); // Prevent browser scroll
          break;
        case 'delete':
        case 'backspace':
          // Delete selected object
          this.shortcutSubject.next({ type: 'delete' });
          break;
        case 'escape':
          // Reset transformation
          this.shortcutSubject.next({ type: 'reset' });
          break;
      }
    });
  }
}
