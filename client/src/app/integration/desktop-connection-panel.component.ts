import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { DesktopConnectionService } from './desktop-connection.service';
import { DesktopRuntimeEvent } from './desktop-protocol';

const MAX_ECHO = { peer: 'max', command: 'echo', payload: { hello: 'artemis' } };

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
    readonly launching = signal(false);
    readonly peerResult = signal<string | null>(null);

    constructor() {
        this.desktop.events$
            .pipe(takeUntilDestroyed())
            .subscribe((event: DesktopRuntimeEvent) => this.lastEvent.set(event));

        this.connect();
    }

    connect(): void {
        this.errorMessage.set(null);
        void this.desktop.connect().catch(() => undefined); // state() and lastError() carry the outcome
    }

    launch(): void {
        this.errorMessage.set(null);
        this.launching.set(true);
        void this.desktop
            .launchAndConnect()
            .catch((error: unknown) => {
                this.errorMessage.set(error instanceof Error ? error.message : 'Could not start the runtime.');
            })
            .finally(() => this.launching.set(false));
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

    listPeers(): Promise<void> {
        return this.runPeerTest(() => this.desktop.request('peer.list'));
    }

    echoPeer(): Promise<void> {
        return this.runPeerTest(() => this.desktop.request('peer.call', MAX_ECHO));
    }

    echoPeerBinary(): Promise<void> {
        return this.runPeerTest(async () => {
            const reply = await this.desktop.requestBinary('peer.call', MAX_ECHO, new Uint8Array([1, 2, 3, 4]), 15_000);
            return { payload: reply.payload, body: Array.from(reply.body) };
        });
    }

    failPeer(): Promise<void> {
        return this.runPeerTest(() => this.desktop.request('peer.call', { peer: 'max', command: 'fail', payload: {} }));
    }

    private async runPeerTest(action: () => Promise<unknown>): Promise<void> {
        this.errorMessage.set(null);
        try {
            this.peerResult.set(JSON.stringify(await action(), null, 2));
        } catch (error) {
            this.errorMessage.set(error instanceof Error ? error.message : 'The peer request failed.');
        }
    }
}
