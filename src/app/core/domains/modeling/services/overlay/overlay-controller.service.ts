import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { OverlayService } from './overlay.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { OverlayType } from '@core/domains/modeling/types/overlay.types';

/**
 * Controller for managing overlay type switching and state
 */
@Injectable({ providedIn: 'root' })
export class OverlayControllerService {
  private readonly overlayService = inject(OverlayService);
  private readonly objectSelectionService = inject(ObjectSelectionService);

  private currentType = new BehaviorSubject<OverlayType>(OverlayType.VERTEX);

  getCurrentType$(): Observable<OverlayType> {
    return this.currentType.asObservable();
  }

  getCurrentType(): OverlayType {
    return this.currentType.value;
  }

  setOverlayType(type: OverlayType): void {
    const selectedObject = this.objectSelectionService.getSelectedObject();
    if (!selectedObject) return;

    this.currentType.next(type);
    this.overlayService.setActiveOverlayType(selectedObject.uuid, type);

    // Clear sub-element selection when switching overlay type
    this.objectSelectionService.clearSelection();
  }

  cycleOverlayType(): void {
    const currentType = this.currentType.value;
    let nextType: OverlayType;

    switch (currentType) {
      case OverlayType.VERTEX:
        nextType = OverlayType.EDGE;
        break;
      case OverlayType.EDGE:
        nextType = OverlayType.FACE;
        break;
      case OverlayType.FACE:
        nextType = OverlayType.VERTEX;
        break;
      default:
        nextType = OverlayType.VERTEX;
    }

    this.setOverlayType(nextType);
  }
}
