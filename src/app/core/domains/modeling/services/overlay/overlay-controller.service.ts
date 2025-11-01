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

  private currentType = new BehaviorSubject<OverlayType>(OverlayType.FACE);
  private persistedType: OverlayType = OverlayType.FACE; // Store persisted type

  getCurrentType$(): Observable<OverlayType> {
    return this.currentType.asObservable();
  }

  getCurrentType(): OverlayType {
    return this.currentType.value;
  }

  setOverlayType(type: OverlayType): void {
    const selectedObject = this.objectSelectionService.getSelectedObject();

    // Always update persisted type
    this.persistedType = type;
    this.currentType.next(type);

    if (!selectedObject) return;

    this.overlayService.setActiveOverlayType(selectedObject.uuid, type);

    // Clear sub-element selection when switching overlay type
    this.objectSelectionService.clearSelection();
  }

  /**
   * Restore the last persisted overlay type for an object
   */
  restorePersistedType(objectUuid: string): void {
    this.currentType.next(this.persistedType);
    this.overlayService.setActiveOverlayType(objectUuid, this.persistedType);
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
