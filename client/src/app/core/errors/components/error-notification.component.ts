import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ErrorService } from '@core/errors/services/error.service';

@Component({
    selector: 'artemis-error-notification',
    standalone: true,
    templateUrl: 'error-notification.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ErrorNotificationComponent {
    private readonly errors = inject(ErrorService);

    private readonly visible = signal(false);

    readonly activeError = computed(() => {
        const error = this.errors.lastError();

        if (!error || !this.visible()) {
            return null;
        }

        return {
            error,
            descriptor: this.errors.descriptor(error),
        };
    });

    constructor() {
        effect((onCleanup) => {
            const error = this.errors.lastError();

            if (!error) {
                this.visible.set(false);
                return;
            }

            // Show each newly reported error.
            this.visible.set(true);

            // Fatal errors remain visible until manually dismissed.
            if (error.report.severity === 'fatal') {
                return;
            }

            const duration = error.report.severity === 'warning' ? 4_000 : 5_000;

            const timer = setTimeout(() => {
                this.visible.set(false);
            }, duration);

            // Cancel the previous timer when another error arrives
            // or the component is destroyed.
            onCleanup(() => clearTimeout(timer));
        });
    }

    dismiss(incidentId: string): void {
        const error = this.errors.lastError();

        if (error?.incidentId === incidentId) {
            // Hide the notification without deleting the error record.
            this.visible.set(false);
        }
    }
}
