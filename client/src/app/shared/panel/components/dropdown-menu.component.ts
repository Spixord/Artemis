import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  inject,
  Input,
  OnDestroy,
  Output,
  ViewContainerRef,
} from '@angular/core';
import { PanelTab, PanelTabDropdownItem } from '../panel.types';
import { FlexibleConnectedPositionStrategy, Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { NgClass } from '@angular/common';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-dropdown-menu',
  templateUrl: './dropdown-menu.component.html',
  imports: [NgClass],
})
export class DropdownMenuComponent implements OnDestroy {
  @Input() items!: PanelTabDropdownItem[];
  @Input() tab!: PanelTab;
  @Output() itemClick = new EventEmitter<PanelTabDropdownItem>();

  private submenus = new Map<string, OverlayRef>();
  private submenuTimers = new Map<string, any>();

  private readonly overlay = inject(Overlay);
  private readonly vcr = inject(ViewContainerRef);

  ngOnDestroy(): void {
    this.closeAllSubmenus();
    this.clearAllTimers();
  }

  onSelect(item: PanelTabDropdownItem): void {
    if (item.disabled || item.children?.length) {
      return;
    }
    item.action?.();
    this.itemClick.emit(item);
  }

  openSubmenu(item: PanelTabDropdownItem, trigger: HTMLElement): void {
    if (!item.children?.length || item.disabled) {
      return;
    }

    // Clear any pending close timer for this item
    this.clearTimer(item.id);

    // If already open, do nothing
    if (this.submenus.has(item.id)) {
      return;
    }

    // Close other submenus at the same level
    this.closeOtherSubmenus(item.id);

    const positionStrategy = this.overlay
      .position()
      .flexibleConnectedTo(trigger)
      .withPositions([
        {
          originX: 'end',
          originY: 'top',
          overlayX: 'start',
          overlayY: 'top',
          offsetX: 4,
        },
        {
          originX: 'start',
          originY: 'top',
          overlayX: 'end',
          overlayY: 'top',
          offsetX: -4,
        },
      ]) as FlexibleConnectedPositionStrategy;

    const overlayRef = this.overlay.create({
      positionStrategy,
      scrollStrategy: this.overlay.scrollStrategies.close(),
      hasBackdrop: false,
      panelClass: 'dropdown-overlay-panel',
    });

    const portal = new ComponentPortal(DropdownMenuComponent, this.vcr);
    const ref = overlayRef.attach(portal);

    ref.instance.items = item.children!;
    ref.instance.tab = this.tab;

    // Forward clicks up the chain
    ref.instance.itemClick.subscribe((selectedItem) => {
      this.itemClick.emit(selectedItem);
    });

    // Handle mouse events on the submenu overlay
    const submenuElement = overlayRef.overlayElement;
    submenuElement.addEventListener('mouseenter', () => this.clearTimer(item.id));
    submenuElement.addEventListener('mouseleave', () => this.scheduleCloseSubmenu(item.id));

    this.submenus.set(item.id, overlayRef);
  }

  scheduleCloseSubmenu(itemId: string): void {
    // Delay closing to allow mouse movement between elements
    const timer = setTimeout(() => {
      const ref = this.submenus.get(itemId);
      if (ref) {
        ref.dispose();
        this.submenus.delete(itemId);
      }
      this.submenuTimers.delete(itemId);
    }, 300);

    this.submenuTimers.set(itemId, timer);
  }

  private closeOtherSubmenus(exceptId: string): void {
    this.submenus.forEach((ref, id) => {
      if (id !== exceptId) {
        ref.dispose();
        this.submenus.delete(id);
        this.clearTimer(id);
      }
    });
  }

  private closeAllSubmenus(): void {
    this.submenus.forEach((ref) => ref.dispose());
    this.submenus.clear();
  }

  private clearTimer(itemId: string): void {
    const timer = this.submenuTimers.get(itemId);
    if (timer) {
      clearTimeout(timer);
      this.submenuTimers.delete(itemId);
    }
  }

  private clearAllTimers(): void {
    this.submenuTimers.forEach((timer) => clearTimeout(timer));
    this.submenuTimers.clear();
  }
}
