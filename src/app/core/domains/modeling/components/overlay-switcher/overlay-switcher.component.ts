import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { OverlayType } from '../../types/overlay.types';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { map } from 'rxjs/operators';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';

@Component({
  selector: 'app-overlay-switcher',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './overlay-switcher.component.html',
  styles: [
    `
      :host {
        display: block;
      }
    `,
  ],
})
export class OverlaySwitcherComponent {
  private readonly overlayController = inject(OverlayControllerService);
  private readonly modeManager = inject(ModeManagerService);

  readonly overlayTypes = [
    OverlayType.VERTEX,
    OverlayType.EDGE,
    OverlayType.FACE,
  ];

  readonly isEditMode$ = this.modeManager.mode$.pipe(
    map((mode) => mode === Mode.EDIT),
  );

  readonly currentType$ = this.overlayController.getCurrentType$();

  setOverlayType(type: OverlayType): void {
    this.overlayController.setOverlayType(type);
  }

  getButtonClass(type: OverlayType): string {
    const currentType = this.overlayController.getCurrentType();
    const baseClass =
      'flex flex-col items-center justify-center gap-1 p-1 rounded-md transition-all duration-200 hover:bg-neutral-700';

    if (type === currentType) {
      return `${baseClass} bg-purple-400 text-neutral-100 hover:bg-purple-500`;
    }

    return `${baseClass} bg-neutral-700/80 text-neutral-400 hover:text-neutral-100`;
  }

  getTooltip(type: OverlayType): string {
    switch (type) {
      case OverlayType.VERTEX:
        return 'Vertex Mode - Select individual vertices';
      case OverlayType.EDGE:
        return 'Edge Mode - Select edges between vertices';
      case OverlayType.FACE:
        return 'Face Mode - Select faces/polygons';
      default:
        return '';
    }
  }

  getIconPath(type: OverlayType): string {
    switch (type) {
      case OverlayType.VERTEX:
        // Point icon
        return 'M12 8v8m-4-4h8';
      case OverlayType.EDGE:
        // Line icon
        return 'M4 20L20 4';
      case OverlayType.FACE:
        // Triangle/polygon icon
        return 'M12 2L2 20h20L12 2z';
      default:
        return '';
    }
  }
}
