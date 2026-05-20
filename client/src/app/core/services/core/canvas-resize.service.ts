import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export type CanvasSize = {
  width: number;
  height: number;
};

@Injectable({ providedIn: 'root' })
export class CanvasResizeService implements OnDestroy {
  private subject = new BehaviorSubject<CanvasSize>({ width: 0, height: 0 });
  private observer: ResizeObserver | null = null;
  private observedElement: HTMLElement | null = null;

  get size$(): Observable<CanvasSize> {
    return this.subject.asObservable();
  }

  observe(element: HTMLElement): void {
    if (!element) {
      return;
    }
    if (this.observedElement === element && this.observer) {
      return;
    }

    this.disconnect();

    this.observedElement = element;
    const emit = (): void => {
      const width = Math.max(0, element.clientWidth || Math.floor(element.getBoundingClientRect().width));
      const height = Math.max(0, element.clientHeight || Math.floor(element.getBoundingClientRect().height));
      this.subject.next({ width, height });
    };

    this.observer = new ResizeObserver(() => emit());
    this.observer.observe(element);
    // emit initial
    emit();
  }

  disconnect(): void {
    if (this.observer && this.observedElement) {
      this.observer.unobserve(this.observedElement);
    }
    this.observer = null;
    this.observedElement = null;
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}
