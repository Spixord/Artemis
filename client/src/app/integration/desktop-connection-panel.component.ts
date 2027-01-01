import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideLoaderCircle, lucidePlug, lucideUnplug } from '@ng-icons/lucide';

import { ArtemisButtonComponent } from '@shared/components/button';
import {
    ArtemisDropdownComponent,
    ArtemisDropdownPanelDirective,
    ArtemisDropdownTriggerDirective,
} from '@shared/components/dropdown';
import { ArtemisTooltipDirective, TooltipContent } from '@shared/components/tooltip';

import { DesktopConnectionService } from './desktop-connection.service';
import { DesktopConnectionState } from './desktop-protocol';

type StatusMeta = { icon: string; label: string; description: string; tone: string; spin?: boolean };

const STATUS: Record<DesktopConnectionState, StatusMeta> = {
    connected: {
        icon: 'lucidePlug',
        label: 'Connected',
        description: 'Artemis is linked to Spixord Desktop on this computer.',
        tone: 'text-ui-status-success',
    },
    connecting: {
        icon: 'lucideLoaderCircle',
        label: 'Connecting',
        description: 'Reaching Spixord Desktop...',
        tone: 'text-ui-status-warning',
        spin: true,
    },
    reconnecting: {
        icon: 'lucideLoaderCircle',
        label: 'Reconnecting',
        description: 'Connection lost. Trying to restore it...',
        tone: 'text-ui-status-warning',
        spin: true,
    },
    disconnected: {
        icon: 'lucideUnplug',
        label: 'Disconnected',
        description: 'Not connected to Spixord Desktop.',
        tone: 'text-ui-text-muted',
    },
    not_running: {
        icon: 'lucideUnplug',
        label: 'Runtime not detected',
        description: 'Spixord Desktop was not detected on this computer.',
        tone: 'text-ui-status-danger',
    },
};

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-desktop-connection-panel',
    standalone: true,
    imports: [
        NgIcon,
        ArtemisButtonComponent,
        ArtemisDropdownComponent,
        ArtemisDropdownPanelDirective,
        ArtemisDropdownTriggerDirective,
        ArtemisTooltipDirective,
    ],
    viewProviders: [provideIcons({ lucidePlug, lucideUnplug, lucideLoaderCircle })],
    templateUrl: './desktop-connection-panel.component.html',
})
export class DesktopConnectionPanelComponent {
    protected readonly desktop = inject(DesktopConnectionService);

    protected readonly launching = signal(false);
    private readonly actionError = signal<string | null>(null);

    protected readonly meta = computed(() => STATUS[this.desktop.state()]);

    protected readonly description = computed(() =>
        this.launching() && this.desktop.state() === 'not_running'
            ? 'Waiting for the runtime. Finish signing in if a browser window opened.'
            : this.meta().description,
    );

    /** "Runtime not detected" is already the status, so its connect error is not repeated. */
    protected readonly error = computed(
        () => this.actionError() ?? (this.desktop.state() === 'not_running' ? null : this.desktop.lastError()),
    );

    protected readonly tooltip = computed<TooltipContent>(() => ({
        title: 'Spixord Desktop',
        description: this.meta().label,
    }));

    protected readonly sending = signal(false);

    constructor() {
        this.connect();
    }

    protected connect(): void {
        this.actionError.set(null);
        void this.desktop.connect().catch(() => undefined); // state() and lastError() carry the outcome
    }

    protected launch(): void {
        this.actionError.set(null);
        this.launching.set(true);
        void this.desktop
            .launchAndConnect()
            .catch((error: unknown) => {
                this.actionError.set(error instanceof Error ? error.message : 'Could not start Spixord Desktop.');
            })
            .finally(() => this.launching.set(false));
    }

    protected sendToMax(): void {
        this.actionError.set(null);
        this.sending.set(true);
        void this.desktop
            .sendSceneToMax()
            .catch((error: unknown) => {
                this.actionError.set(error instanceof Error ? error.message : 'Could not send the scene.');
            })
            .finally(() => this.sending.set(false));
    }

    protected disconnect(): void {
        this.desktop.disconnect();
    }
}
