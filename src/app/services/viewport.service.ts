import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type ShadingMode = 'solid' | 'wireframe' | 'material' | 'rendered';

@Injectable({
  providedIn: 'root',
})
export class ViewportService {
  private shadingModeSubject = new BehaviorSubject<ShadingMode>('solid');
  public shadingMode$ = this.shadingModeSubject.asObservable();

  setShadingMode(mode: ShadingMode) {
    this.shadingModeSubject.next(mode);
  }

  getCurrentShadingMode(): ShadingMode {
    return this.shadingModeSubject.value;
  }
}
