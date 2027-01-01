import { inject, Injectable, NgZone } from '@angular/core';
import { Overlay, OverlayPositionBuilder, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { ContextMenuComponent, ContextMenuItem } from '@core/components/context-menu/context-menu.component';
import { Subject } from 'rxjs';

export type MenuPosition = { x: number; y: number };

@Injectable({ providedIn: 'root' })
export class ContextMenuService {
  private overlayRefs: OverlayRef[] = [];
  private overlay = inject(Overlay);
  private overlayPositionBuilder = inject(OverlayPositionBuilder);
  private ngZone = inject(NgZone);

  menuClosed = new Subject<void>();

  openContextMenu(trigger: MouseEvent | MenuPosition, items: ContextMenuItem[], title?: string): void {
    const x = 'clientX' in trigger ? trigger.clientX : trigger.x;
    const y = 'clientY' in trigger ? trigger.clientY : trigger.y;

    if ('preventDefault' in trigger) {
      trigger.preventDefault();
    }

    this.closeAll();

    const positionStrategy = this.overlayPositionBuilder
      .flexibleConnectedTo({ x, y })
      .withPositions([{ originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'top' }]);

    this.createMenuOverlay(positionStrategy, items, title, 0);
  }

  openSubmenu(position: { x: number; y: number }, items: ContextMenuItem[], level: number): void {
    this.closeLevelsFrom(level);

    const positionStrategy = this.overlayPositionBuilder
      .flexibleConnectedTo({ x: position.x, y: position.y })
      .withPositions([
        {
          originX: 'end',
          originY: 'top',
          overlayX: 'start',
          overlayY: 'top',
          offsetX: 4, // Small gap to prevent accidental hovering of parent border
        },
      ]);

    this.createMenuOverlay(positionStrategy, items, undefined, level);
  }

  private createMenuOverlay(strategy: any, items: ContextMenuItem[], title: string | undefined, level: number): void {
    const overlayRef = this.overlay.create({
      positionStrategy: strategy,
      hasBackdrop: level === 0,
      backdropClass: 'cdk-overlay-transparent-backdrop',
    });

    if (level === 0) {
      overlayRef.backdropClick().subscribe(() => this.closeAll());
    }

    const portal = new ComponentPortal(ContextMenuComponent);
    const componentRef = overlayRef.attach(portal);

    componentRef.setInput('items', items);
    componentRef.setInput('title', title);
    componentRef.setInput('level', level);

    this.overlayRefs.push(overlayRef);
  }

  closeLevelsFrom(level: number): void {
    while (this.overlayRefs.length > level) {
      const ref = this.overlayRefs.pop();
      ref?.dispose();
    }
  }

  closeAll(): void {
    this.overlayRefs.forEach((ref) => ref.dispose());
    this.overlayRefs = [];
    this.menuClosed.next();
  }

  private setupGlobalRightClickListener(): void {
    this.ngZone.runOutsideAngular(() => {
      document.addEventListener(
        'contextmenu',
        (e) => {
          if (this.overlayRefs.length > 0) {
            e.preventDefault();
            this.ngZone.run(() => this.closeAll());
          }
        },
        true,
      );
    });
  }
}
