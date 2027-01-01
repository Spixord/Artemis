import { Injectable, OnDestroy } from '@angular/core';
import { Observable, Subject } from 'rxjs';

export type CanvasSize = {
    width: number;
    height: number;
};

@Injectable({ providedIn: 'root' })
export class CanvasResizeService implements OnDestroy {
    private entries = new Map<HTMLElement, { observer: ResizeObserver; subject: Subject<CanvasSize> }>();

    observe(element: HTMLElement): Observable<CanvasSize> {
        const existing = this.entries.get(element);
        if (existing) {
            return existing.subject.asObservable();
        }

        const subject = new Subject<CanvasSize>();

        const emit = (): void => {
            const rect = element.getBoundingClientRect();
            const width = Math.max(0, element.clientWidth || Math.floor(rect.width));
            const height = Math.max(0, element.clientHeight || Math.floor(rect.height));
            subject.next({ width, height });
        };

        const observer = new ResizeObserver(() => emit());
        observer.observe(element);

        this.entries.set(element, { observer, subject });

        // emit initial size
        emit();

        return subject.asObservable();
    }

    unobserve(element: HTMLElement): void {
        const entry = this.entries.get(element);
        if (!entry) {
            return;
        }
        entry.observer.unobserve(element);
        entry.observer.disconnect();
        entry.subject.complete();
        this.entries.delete(element);
    }

    ngOnDestroy(): void {
        for (const [element, entry] of this.entries) {
            entry.observer.unobserve(element);
            entry.observer.disconnect();
            entry.subject.complete();
        }
        this.entries.clear();
    }
}
