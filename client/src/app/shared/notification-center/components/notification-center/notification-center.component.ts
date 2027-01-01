import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule, NgClass } from '@angular/common';
import {
  Notification,
  NotificationService,
} from '@services/core/notification.service';

@Component({
  selector: 'app-notification-center',
  standalone: true,
  imports: [CommonModule, NgClass],
  templateUrl: './notification-center.component.html',
  styles: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationCenterComponent {
  private svc = inject(NotificationService);
  notifications: Notification[] = [];

  constructor() {
    this.svc.notifications$.subscribe((list) => (this.notifications = list));
  }

  trackById(_: number, n: Notification) {
    return n.id;
  }

  dismiss(id: string) {
    this.svc.remove(id);
  }

  titleForType(t: string) {
    switch (t) {
      case 'success':
        return 'Success';
      case 'error':
        return 'Error';
      case 'warn':
        return 'Warning';
      default:
        return 'Info';
    }
  }

  toastClass(type: string) {
    const base = 'border p-3';
    switch (type) {
      case 'success':
        return base + ' border-green-600';
      case 'error':
        return base + ' border-red-600';
      case 'warn':
        return base + ' border-yellow-500';
      default:
        return base + ' border-neutral-700';
    }
  }
}
