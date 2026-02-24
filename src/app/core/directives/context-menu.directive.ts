import { Directive, HostListener, inject, input } from '@angular/core';
import { ContextMenuService } from '@services/core/context-menu.service';
import { CommandRegistryService } from '@services/core/command-registry.service';

@Directive({
  selector: '[appContextMenu]',
})
export class ContextMenuDirective {
  readonly menuTitle = input<string | undefined>(undefined);
  readonly workspace = input.required<string>({ alias: 'appContextMenu' });

  private readonly commandRegistryService = inject(CommandRegistryService);
  private readonly contextMenuService = inject(ContextMenuService);

  @HostListener('contextmenu', ['$event'])
  onRightClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();

    const items = this.commandRegistryService.getAvailableActions(this.workspace());
    this.contextMenuService.openContextMenu(event, items, this.menuTitle());
  }
}
