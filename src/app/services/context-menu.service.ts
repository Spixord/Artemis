import { Injectable, Injector, ComponentRef, ApplicationRef } from '@angular/core';
import { Overlay, OverlayRef, OverlayPositionBuilder } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import {ContextMenuComponent, ContextMenuItem} from '../components/context-menu/context-menu.component';
import {Subject} from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class ContextMenuService {
  private overlayRef!: OverlayRef;
  public menuClosed = new Subject<void>();

  constructor(
    private overlay: Overlay,
    private injector: Injector,
    private positionBuilder: OverlayPositionBuilder,
    private appRef: ApplicationRef
  ) {}

  openContextMenu(event: MouseEvent, items: ContextMenuItem[]) {
    event.preventDefault();

    this.close();

    const positionStrategy = this.positionBuilder
      .flexibleConnectedTo({ x: event.clientX, y: event.clientY })
      .withPositions([
        {
          originX: 'start',
          originY: 'top',
          overlayX: 'start',
          overlayY: 'top'
        }
      ]);

    this.overlayRef = this.overlay.create({
      positionStrategy,
      hasBackdrop: true,
      backdropClass: 'cdk-overlay-transparent-backdrop'
    });

    this.overlayRef.backdropClick().subscribe(() => {
      this.close();
      this.menuClosed.next();
    });

    this.overlayRef.detachments().subscribe(() => {
      this.menuClosed.next();
    });

    const contextMenuPortal = new ComponentPortal(ContextMenuComponent);
    const componentRef: ComponentRef<ContextMenuComponent> = this.overlayRef.attach(contextMenuPortal);
    componentRef.instance.items = items;
  }

  close() {
    if (this.overlayRef) {
      this.overlayRef.dispose();
    }
  }
}
