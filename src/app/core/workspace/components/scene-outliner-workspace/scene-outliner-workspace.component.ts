import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SearchBarComponent } from '@components/search-bar/search-bar.component';
import { SceneOutlinerComponent } from '@components/scene-outliner/scene-outliner.component';

@Component({
  selector: 'app-scene-outliner-workspace',
  standalone: true,
  imports: [CommonModule, SearchBarComponent, SceneOutlinerComponent],
  templateUrl: './scene-outliner-workspace.component.html',
})
export class SceneOutlinerWorkspaceComponent {}
