import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { DesktopConnectionService } from './desktop-connection.service';
import { DesktopRuntimeEvent } from './desktop-protocol';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-desktop-connection-panel',
    standalone: true,
    templateUrl: './desktop-connection-panel.component.html',
})
export class DesktopConnectionPanelComponent {
    readonly desktop = inject(DesktopConnectionService);
    readonly errorMessage = signal<string | null>(null);
    readonly pingResult = signal<string | null>(null);
    readonly lastEvent = signal<DesktopRuntimeEvent | null>(null);

    constructor() {
        this.desktop.events$
            .pipe(takeUntilDestroyed())
            .subscribe((event: DesktopRuntimeEvent) => this.lastEvent.set(event));
    }

    connect(token: string): void {
        this.errorMessage.set(null);
        void this.desktop.connect(token).catch((error: unknown) => {
            this.errorMessage.set(error instanceof Error ? error.message : 'Could not connect to the local runtime.');
        });
    }

    disconnect(): void {
        this.desktop.disconnect();
    }

    async ping(): Promise<void> {
        this.errorMessage.set(null);
        try {
            const result = await this.desktop.request<Record<string, unknown>>('runtime.ping');
            this.pingResult.set(JSON.stringify(result, null, 2));
        } catch (error) {
            this.errorMessage.set(error instanceof Error ? error.message : 'The runtime ping failed.');
        }
    }

    formatEvent(event: DesktopRuntimeEvent | null): string {
        return event ? JSON.stringify(event, null, 2) : '';
    }
}
