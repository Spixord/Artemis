import { Component, Input, OnInit } from '@angular/core';

export interface ContextMenuItem {
  label: string;
  icon?: string;
  action?: () => void;
  disabled?: boolean;
  submenu?: ContextMenuItem[];
  separator?: boolean;
}

@Component({
  selector: 'app-context-menu',
  templateUrl: './context-menu.component.html',
})
export class ContextMenuComponent implements OnInit {
  @Input() items: ContextMenuItem[] = [];
  @Input() title?: string;

  ngOnInit() {
    // Focus the menu for keyboard navigation
    setTimeout(() => {
      const firstButton = document.querySelector(
        '.context-menu-item',
      ) as HTMLElement;
      if (firstButton) {
        firstButton.focus();
      }
    });
  }

  onClick(item: ContextMenuItem, event?: MouseEvent) {
    if (item.disabled || item.separator) {
      return;
    }

    if (item.submenu) {
      // Handle submenu logic here if needed
      return;
    }

    if (item.action) {
      item.action();
    }
  }

  onKeyDown(event: KeyboardEvent, item: ContextMenuItem) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.onClick(item);
    }
  }
}
