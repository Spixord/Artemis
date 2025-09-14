import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import {
  NotificationCenterComponent
} from '@shared/notification-center/components/notification-center/notification-center.component';
import { LoadingBarComponent } from '@shared/loading-bar/components/loading-bar/loading-bar.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, NotificationCenterComponent, LoadingBarComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  title = 'Playground';
}
