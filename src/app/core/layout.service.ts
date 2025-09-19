import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class LayoutService {
  private leftSidebarPx$ = new BehaviorSubject<number>(0);
  private rightSidebarPx$ = new BehaviorSubject<number>(0);

  constructor() {
    this.syncCssVars(0, 0);
  }

  setLeftSidebarWidth(px: number): void {
    this.leftSidebarPx$.next(px);
    this.syncCssVars(this.leftSidebarPx$.value, this.rightSidebarPx$.value);
  }
  getLeftSidebarWidth$(): Observable<number> {
    return this.leftSidebarPx$.asObservable();
  }
  getLeftSidebarWidth(): number {
    return this.leftSidebarPx$.value;
  }

  setRightSidebarWidth(px: number): void {
    this.rightSidebarPx$.next(px);
    this.syncCssVars(this.leftSidebarPx$.value, this.rightSidebarPx$.value);
  }
  getRightSidebarWidth$(): Observable<number> {
    return this.rightSidebarPx$.asObservable();
  }
  getRightSidebarWidth(): number {
    return this.rightSidebarPx$.value;
  }

  private syncCssVars(left: number, right: number): void {
    document.documentElement.style.setProperty(
      '--left-sidebar-width',
      `${left}px`,
    );
    document.documentElement.style.setProperty(
      '--right-sidebar-width',
      `${right}px`,
    );
    document.documentElement.classList.toggle(
      'sidebars-open',
      left + right > 0,
    );
  }
}
