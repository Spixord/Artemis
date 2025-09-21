import { ComponentRef, inject, Injectable, NgZone } from '@angular/core';
import {
  Overlay,
  OverlayPositionBuilder,
  OverlayRef,
} from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import {
  ContextMenuComponent,
  ContextMenuItem,
} from '@core/components/context-menu/context-menu.component';
import { Subject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class ContextMenuService {
  private overlayRef!: OverlayRef;
  public menuClosed = new Subject<void>();
  public isMenuOpen = false;
  private overlay = inject(Overlay);
  private overlayPositionBuilder = inject(OverlayPositionBuilder);
  private ngZone = inject(NgZone);

  constructor() {
    this.setupGlobalRightClickListener();
  }

  private setupGlobalRightClickListener() {
    this.ngZone.runOutsideAngular(() => {
      document.addEventListener(
        'contextmenu',
        (event: MouseEvent) => {
          if (this.isMenuOpen) {
            event.preventDefault();

            this.ngZone.run(() => {
              this.close();
            });
          }
        },
        true,
      );
    });
  }

  openContextMenu(event: MouseEvent, items: ContextMenuItem[]) {
    event.preventDefault();

    this.close();

    const positionStrategy = this.overlayPositionBuilder
      .flexibleConnectedTo({ x: event.clientX, y: event.clientY })
      .withPositions([
        {
          originX: 'start',
          originY: 'top',
          overlayX: 'start',
          overlayY: 'top',
        },
      ]);

    this.overlayRef = this.overlay.create({
      positionStrategy,
      hasBackdrop: true,
      backdropClass: 'cdk-overlay-transparent-backdrop',
    });

    this.overlayRef.backdropClick().subscribe(() => {
      this.close();
      this.menuClosed.next();
    });

    this.overlayRef.detachments().subscribe(() => {
      this.menuClosed.next();
    });

    const contextMenuPortal = new ComponentPortal(ContextMenuComponent);
    const componentRef: ComponentRef<ContextMenuComponent> =
      this.overlayRef.attach(contextMenuPortal);
    componentRef.instance.items = items;

    this.isMenuOpen = true;
  }

  close() {
    if (this.overlayRef) {
      this.overlayRef.dispose();
      this.isMenuOpen = false;
    }
  }
}
