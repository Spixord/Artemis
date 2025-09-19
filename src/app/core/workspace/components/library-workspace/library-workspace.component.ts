import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SearchBarComponent } from '@components/search-bar/search-bar.component';
import { TransformControlsComponent } from '@components/transform-controls/transform-controls.component';

@Component({
  selector: 'app-library-workspace',
  standalone: true,
  imports: [CommonModule, SearchBarComponent, TransformControlsComponent],
  templateUrl: './library-workspace.component.html',
})
export class LibraryWorkspaceComponent {}
