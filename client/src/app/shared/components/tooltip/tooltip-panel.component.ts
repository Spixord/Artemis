import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ArtemisShortcutKeysComponent } from '@shared/components/shortcut-keys/shortcut-keys.component';
import { TooltipContent } from './tooltip.types';

@Component({
    selector: 'artemis-tooltip-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ArtemisShortcutKeysComponent],
    templateUrl: './tooltip-panel.component.html',
})
export class ArtemisTooltipPanelComponent {
    readonly content = input.required<TooltipContent>();
}
