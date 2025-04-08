import {
  Injectable,
  Injector,
  ComponentRef,
  ApplicationRef,
  NgZone,
} from '@angular/core';
import {
  Overlay,
  OverlayRef,
  OverlayPositionBuilder,
} from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import {
  ContextMenuComponent,
  ContextMenuItem,
} from '../components/context-menu/context-menu.component';
import { Subject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class ContextMenuService {
  private overlayRef!: OverlayRef;
  private documentClickListener: Function | null = null;
  public menuClosed = new Subject<void>();
  public isMenuOpen = false;

  constructor(
    private overlay: Overlay,
    private injector: Injector,
    private positionBuilder: OverlayPositionBuilder,
    private appRef: ApplicationRef,
    private ngZone: NgZone,
  ) {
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

    const positionStrategy = this.positionBuilder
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

    // Set flag indicating menu is open
    this.isMenuOpen = true;
  }

  close() {
    if (this.overlayRef) {
      this.overlayRef.dispose();
      this.isMenuOpen = false;
    }
  }
}
