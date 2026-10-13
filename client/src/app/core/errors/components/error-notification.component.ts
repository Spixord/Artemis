import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ErrorService } from '@core/errors/services/error.service';

@Component({
    selector: 'app-error-notification',
    standalone: true,
    templateUrl: 'error-notification.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ErrorNotificationComponent {
    private readonly errors = inject(ErrorService);

    readonly activeError = computed(() => {
        const error = this.errors.lastError();

        if (!error) {
            return null;
        }

        return {
            error,
            descriptor: this.errors.descriptor(error),
        };
    });

    dismiss(incidentId: string): void {
        this.errors.clear(incidentId);
    }
}
