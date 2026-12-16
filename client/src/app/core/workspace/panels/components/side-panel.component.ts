import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideSlidersHorizontal, lucideX } from '@ng-icons/lucide';
import { VisibilityService } from '@services/visibility-service';
import { PanelSide } from '../types/panel.types';

const PANEL_POS: Record<PanelSide, string> = {
    left: 'top-4 bottom-4 left-4',
    right: 'top-0 bottom-0 right-0',
    top: 'top-4 left-4 right-4',
    bottom: 'bottom-4 left-4 right-4',
};

const HANDLE_POS: Record<PanelSide, string> = {
    left: 'top-4 left-0',
    right: 'top-1/2 right-0',
    top: 'top-4 left-1/2 -translate-x-1/2',
    bottom: 'bottom-4 left-1/2 -translate-x-1/2',
};

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-side-panel',
    standalone: true,
    imports: [NgIcon],
    viewProviders: [provideIcons({ lucideX, lucideSlidersHorizontal })],
    templateUrl: './side-panel.component.html',
})
export class SidePanelComponent implements OnInit {
    private readonly visibility = inject(VisibilityService);

    readonly panelId = input.required<string>();
    readonly side = input<PanelSide>('right');
    readonly title = input('');
    readonly size = input(288);
    readonly defaultOpen = input(true);

    readonly open = computed(() => this.visibility.isVisible(this.panelId()));
    protected readonly vertical = computed(() => this.side() === 'left' || this.side() === 'right');
    protected readonly panelPos = computed(() => PANEL_POS[this.side()]);
    protected readonly handlePos = computed(() => HANDLE_POS[this.side()]);

    ngOnInit(): void {
        this.visibility.register(this.panelId(), this.defaultOpen());
    }

    toggle(): void {
        this.visibility.toggle(this.panelId());
    }
}
