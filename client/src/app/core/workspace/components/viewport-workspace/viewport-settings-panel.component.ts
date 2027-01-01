import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DraggableNumberInputComponent } from '@shared/components/draggable-number-input/draggable-number-input.component';
import { ViewportSettingsService } from '../../services/viewport-settings.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-viewport-settings-panel',
    standalone: true,
    imports: [DraggableNumberInputComponent],
    templateUrl: './viewport-settings-panel.component.html',
})
export class ViewportSettingsPanelComponent {
    protected readonly settings = inject(ViewportSettingsService);
    protected readonly minNear = ViewportSettingsService.MIN_NEAR;
    protected readonly maxFar = ViewportSettingsService.MAX_FAR;
}
