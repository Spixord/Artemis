import { ChangeDetectionStrategy, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NotificationCenterComponent } from '@shared/notification-center/components/notification-center/notification-center.component';
import { LoadingBarComponent } from '@shared/loading-bar/components/loading-bar/loading-bar.component';
import { SceneSaveManagerService } from '@services/scene/scene-save-manager.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-root',
    standalone: true,
    imports: [RouterOutlet, NotificationCenterComponent, LoadingBarComponent],
    templateUrl: './app.component.html',
})
export class AppComponent implements OnInit, OnDestroy {
    title = 'Artemis';
    private readonly sceneSaveManager = inject(SceneSaveManagerService);

    ngOnInit(): void {
        // Start autosave every 30 seconds
        // this.sceneSaveManager.startAutosave(30000);
        //
        // // Listener for autosave events
        // this.sceneSaveManager.getSaveResult$().subscribe((result) => {
        //   console.log('Scene save result:', result);
        // });
    }

    ngOnDestroy(): void {
        this.sceneSaveManager.stopAutosave();
    }
}
