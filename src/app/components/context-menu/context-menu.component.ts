// context-menu.component.ts
import { Component, Input } from '@angular/core';

export interface ContextMenuItem {
  label: string;
  icon?: string;
  action: () => void;
  disabled?: boolean;
}

@Component({
  selector: 'app-context-menu',
  templateUrl: './context-menu.component.html',
})
export class ContextMenuComponent {
  @Input() items: ContextMenuItem[] = [];

  onClick(item: ContextMenuItem) {
    item.action();
  }
}
