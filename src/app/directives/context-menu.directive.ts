import { Directive, HostListener, Input } from '@angular/core';
import { ContextMenuItem } from '@components/context-menu/context-menu.component';
import { ContextMenuService } from '@services/core/context-menu.service';

@Directive({
  selector: '[appContextMenu]',
})
export class ContextMenuDirective {
  @Input('appContextMenu') menuItems: ContextMenuItem[] = [];

  constructor(private contextMenuService: ContextMenuService) {}

  @HostListener('contextmenu', ['$event'])
  onRightClick(event: MouseEvent) {
    this.contextMenuService.openContextMenu(event, this.menuItems);

    event.stopPropagation();
  }
}
