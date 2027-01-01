import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { OverlayModule } from '@angular/cdk/overlay';
import { PortalModule } from '@angular/cdk/portal';

import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideChevronDown } from '@ng-icons/lucide';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ArtemisButtonComponent } from '@shared/components/button';
import { ArtemisDropdownComponent } from '@shared/components/dropdown/dropdown.component';
import { ArtemisDropdownPanelDirective } from '@shared/components/dropdown/dropdown-panel.directive';
import { ArtemisDropdownTriggerDirective } from '@shared/components/dropdown/dropdown-trigger.directive';

@Component({
    selector: 'artemis-mode-switcher',
    standalone: true,
    imports: [
        CommonModule,
        OverlayModule,
        PortalModule,
        NgIcon,
        ArtemisButtonComponent,
        ArtemisDropdownComponent,
        ArtemisDropdownTriggerDirective,
        ArtemisDropdownPanelDirective,
    ],
    providers: [provideIcons({ lucideCheck, lucideChevronDown })],
    templateUrl: './mode-switcher.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModeSwitcherComponent implements OnDestroy {
    private modeManagerService = inject(ModeManagerService);
    private objectSelectionService = inject(ObjectSelectionService);
    private cdr = inject(ChangeDetectorRef);
    private sub = new Subscription();

    modes = Mode;
    currentMode: Mode = Mode.OBJECT;

    readonly canOpen = this.objectSelectionService.hasSelectedObject;

    constructor() {
        this.sub.add(
            this.modeManagerService.mode$.subscribe((mode) => {
                this.currentMode = mode;
                this.cdr.markForCheck();
            }),
        );
    }

    ngOnDestroy(): void {
        this.sub.unsubscribe();
    }

    select(mode: Mode): void {
        this.modeManagerService.setMode(mode).catch((error) => {
            console.error('Failed to change mode:', error);
        });
    }
}
