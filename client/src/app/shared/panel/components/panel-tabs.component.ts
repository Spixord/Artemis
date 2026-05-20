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
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { PanelTab, PanelTabDropdownItem, PanelTabsTheme } from '../panel.types';
import { DropdownMenuComponent } from './dropdown-menu.component';
import { NgIcon } from '@ng-icons/core';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-panel-tabs',
  templateUrl: './panel-tabs.component.html',
  imports: [NgIcon],
  standalone: true,
})
export class PanelTabsComponent implements OnDestroy {
  @Input() theme?: PanelTabsTheme;
  @Input() tabs: PanelTab[] = [];
  @Input() activeTab?: string;
  @Output() activeTabChange = new EventEmitter<string>();
  @Output() tabClick = new EventEmitter<PanelTab>();
  @Output() dropdownItemClick = new EventEmitter<{
    tab: PanelTab;
    item: PanelTabDropdownItem;
  }>();

  private overlayRef: OverlayRef | null = null;
  protected currentTabForDropdown: PanelTab | null = null;
  private overlay = inject(Overlay);
  private vcr = inject(ViewContainerRef);

  ngOnDestroy() {
    this.disposeOverlay();
  }

  selectTab(tab: PanelTab): void {
    if (tab.disabled) {
      return;
    }

    this.activeTab = tab.id;
    this.activeTabChange?.emit(tab.id);
    this.tabClick?.emit(tab);
    this.disposeOverlay();
  }

  toggleDropdown(tab: PanelTab, trigger: HTMLElement): void {
    if (tab.disabled || !tab.children?.length) {
      return;
    }

    // If already open on same tab, close
    if (this.overlayRef && this.currentTabForDropdown?.id === tab.id) {
      this.disposeOverlay();
      return;
    }

    // Create new overlay
    this.disposeOverlay();
    this.currentTabForDropdown = tab;

    const positionStrategy = this.overlay
      .position()
      .flexibleConnectedTo(trigger)
      .withPositions([
        {
          originX: 'start',
          originY: 'bottom',
          overlayX: 'start',
          overlayY: 'top',
          offsetY: 4,
        },
        {
          originX: 'end',
          originY: 'bottom',
          overlayX: 'end',
          overlayY: 'top',
          offsetY: 4,
        },
      ]);

    this.overlayRef = this.overlay.create({
      positionStrategy,
      scrollStrategy: this.overlay.scrollStrategies.close(),
      hasBackdrop: true,
      backdropClass: 'cdk-overlay-transparent-backdrop',
      panelClass: 'dropdown-overlay-panel',
    });

    // Handle backdrop clicks and escape key
    this.overlayRef.backdropClick().subscribe(() => this.disposeOverlay());
    this.overlayRef.keydownEvents().subscribe((event) => {
      if (event.key === 'Escape') {
        this.disposeOverlay();
      }
    });

    // Attach component
    const portal = new ComponentPortal(DropdownMenuComponent, this.vcr);
    const cmpRef = this.overlayRef.attach(portal);

    cmpRef.instance.tab = tab;
    cmpRef.instance.items = tab.children!;

    // Handle item selection
    cmpRef.instance.itemClick.subscribe((item) => {
      this.dropdownItemClick?.emit({ tab, item });
      this.disposeOverlay();
    });
  }

  private disposeOverlay(): void {
    if (this.overlayRef) {
      this.overlayRef.dispose();
      this.overlayRef = null;
      this.currentTabForDropdown = null;
    }
  }

  getTabClasses(tab: PanelTab): string {
    if (tab.noTheme) {
      return '';
    }

    const classes = [
      this.theme?.tab?.base || 'flex items-center px-3 py-1 text-xs text-neutral-200 font-medium rounded-t-md',
    ];

    if (tab.disabled) {
      classes.push(this.theme?.tab?.disabled || 'text-neutral-400 cursor-not-allowed');
    } else if (tab.id === this.activeTab) {
      classes.push(this.theme?.tab?.active || 'bg-neutral-700 text-white');
    } else {
      classes.push(
        this.theme?.tab?.inactive || 'text-neutral-200',
        this.theme?.tab?.hover || 'hover:text-white hover:bg-neutral-700',
      );
    }

    if (tab.type === 'dropdown') {
      classes.push('relative');
      if (this.currentTabForDropdown?.id === tab.id) {
        classes.push(this.theme?.tab?.active || 'bg-neutral-700 text-white');
      }
    }

    return classes.join(' ');
  }

  getBadgeClasses(): string {
    return this.theme?.badge?.base || 'ml-2 px-1.5 py-0.5 text-xs bg-red-500 text-white rounded-full';
  }
}
