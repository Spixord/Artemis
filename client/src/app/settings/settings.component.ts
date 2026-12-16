import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeft, lucideKeyboard } from '@ng-icons/lucide';

const NAV = [{ label: 'Keyboard Shortcuts', icon: 'lucideKeyboard', path: '/settings/shortcuts' }];

@Component({
    selector: 'artemis-settings',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [RouterOutlet, RouterLink, RouterLinkActive, NgIcon],
    viewProviders: [provideIcons({ lucideArrowLeft, lucideKeyboard })],
    host: { class: 'flex h-full w-full bg-ui-canvas text-ui-text' },
    templateUrl: './settings.component.html',
})
export class SettingsComponent {
    protected readonly nav = NAV;
}
