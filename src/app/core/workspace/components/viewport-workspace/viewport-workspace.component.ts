import { Component } from '@angular/core';
import { ThreeCanvasComponent } from '@three-canvas/three-canvas.component';
import { CommonModule } from '@angular/common';
import { ToolShelfComponent } from '@components/tool-shelf/tool-shelf.component';
import { ViewportShadingComponent } from '@components/viewport-shading/viewport-shading.component';

@Component({
  selector: 'app-viewport-workspace',
  standalone: true,
  imports: [
    CommonModule,
    ThreeCanvasComponent,
    ToolShelfComponent,
    ViewportShadingComponent,
  ],
  templateUrl: './viewport-workspace.component.html',
})
export class ViewportWorkspaceComponent {}
