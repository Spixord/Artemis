import { Injectable } from '@angular/core';
import { BehaviorSubject, timer } from 'rxjs';

export type NotificationType = 'info' | 'success' | 'error' | 'warn';

export interface Notification {
  id: string;
  type: NotificationType;
  title?: string;
  message: string;
  createdAt: number;
  autoDismiss?: boolean;
  durationMs?: number;
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private subject = new BehaviorSubject<Notification[]>([]);
  public notifications$ = this.subject.asObservable();

  private idCounter = 0;

  private makeId() {
    return `${Date.now().toString(36)}-${++this.idCounter}`;
  }

  push(n: Omit<Notification, 'id' | 'createdAt'>) {
    const notif: Notification = {
      id: this.makeId(),
      createdAt: Date.now(),
      autoDismiss: true,
      durationMs: 6000,
      ...n,
    };
    const cur = this.subject.value;
    this.subject.next([notif, ...cur]);

    if (notif.autoDismiss && notif.durationMs && notif.durationMs > 0) {
      timer(notif.durationMs).subscribe(() => this.remove(notif.id));
    }
    return notif.id;
  }

  info(message: string, title?: string, opts?: Partial<Notification>) {
    return this.push({ type: 'info', message, title, ...opts });
  }
  success(message: string, title?: string, opts?: Partial<Notification>) {
    return this.push({ type: 'success', message, title, ...opts });
  }
  error(message: string, title?: string, opts?: Partial<Notification>) {
    return this.push({ type: 'error', message, title, ...opts });
  }
  warn(message: string, title?: string, opts?: Partial<Notification>) {
    return this.push({ type: 'warn', message, title, ...opts });
  }

  remove(id: string) {
    this.subject.next(this.subject.value.filter((n) => n.id !== id));
  }

  clear() {
    this.subject.next([]);
  }
}
