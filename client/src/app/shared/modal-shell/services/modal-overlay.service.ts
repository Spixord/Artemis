import { inject, Injectable, Injector, Type } from '@angular/core';
import { GlobalPositionStrategy, Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { ModalShellComponent } from '@shared/modal-shell/components/modal-shell/modal-shell.component';

@Injectable({ providedIn: 'root' })
export class ModalOverlayService {
    private overlayRef: OverlayRef | null = null;

    private readonly overlay = inject(Overlay);
    private readonly injector = inject(Injector);

    open(title: string, component: Type<any>): void {
        this.close();

        const positionStrategy: GlobalPositionStrategy = this.overlay
            .position()
            .global()
            .centerHorizontally()
            .centerVertically();

        this.overlayRef = this.overlay.create({
            positionStrategy,
            hasBackdrop: true,
            backdropClass: ['bg-black/60', 'backdrop-blur-sm'],
            panelClass: ['modal-overlay-panel'],
            scrollStrategy: this.overlay.scrollStrategies.block(),
            disposeOnNavigation: true,
        });

        this.overlayRef.backdropClick().subscribe(() => this.close());
        this.overlayRef.keydownEvents().subscribe((event) => {
            if (event.key === 'Escape') {
                this.close();
            }
        });

        const portal = new ComponentPortal(ModalShellComponent, null, this.injector);
        const shellRef = this.overlayRef.attach(portal);

        shellRef.setInput('title', title);
        shellRef.setInput('close', () => this.close());
        shellRef.setInput('contentComponent', component);
    }

    close(): void {
        this.overlayRef?.dispose();
        this.overlayRef = null;
    }
}
