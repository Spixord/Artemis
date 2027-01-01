import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';

import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { map } from 'rxjs/operators';
import { OverlayControllerService } from '@core/domains/modeling/services/overlay/overlay-controller.service';
import { OverlayType } from '@core/domains/modeling/types/overlay-mode.types';
import { ArtemisButtonComponent } from '@shared/components/button';
import { ArtemisTooltipDirective, TooltipContent } from '@shared/components/tooltip';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-overlay-switcher',
    standalone: true,
    imports: [CommonModule, ArtemisButtonComponent, ArtemisTooltipDirective],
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
    private readonly overlayControllerService = inject(OverlayControllerService);
    private readonly modeManagerService = inject(ModeManagerService);

    readonly overlayTypes: readonly OverlayType[] = [OverlayType.VERTEX, OverlayType.EDGE, OverlayType.FACE];

    readonly isEditMode$ = this.modeManagerService.mode$.pipe(map((mode) => mode === Mode.EDIT));

    setOverlayType(type: OverlayType): void {
        this.overlayControllerService.setOverlayType(type);
    }

    isCurrent(type: OverlayType): boolean {
        return this.overlayControllerService.currentType() === type;
    }

    getTooltip(type: OverlayType): TooltipContent {
        switch (type) {
            case OverlayType.VERTEX:
                return { title: 'Vertex Mode' };

            case OverlayType.EDGE:
                return { title: 'Edge Mode' };

            case OverlayType.FACE:
                return { title: 'Face Mode' };

            default:
                return { title: '' };
        }
    }

    getIconPath(type: OverlayType): string {
        switch (type) {
            case OverlayType.VERTEX:
                return 'M12 8v8m-4-4h8';
            case OverlayType.EDGE:
                return 'M4 20L20 4';
            case OverlayType.FACE:
                return 'M12 2L2 20h20L12 2z';
            default:
                return '';
        }
    }
}
