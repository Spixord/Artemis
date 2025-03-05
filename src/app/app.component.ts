import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import {ThreeCanvasComponent} from './three-canvas/three-canvas.component';
import {MenuBarComponent} from './components/menu-bar/menu-bar.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  title = 'VulkanUI';
}
