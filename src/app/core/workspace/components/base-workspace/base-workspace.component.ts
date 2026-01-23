import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { WorkspaceContainer } from '../../models/workspace';

@Component({
  selector: 'app-base-workspace',
  templateUrl: './base-workspace.component.html',
  standalone: true,
  imports: [CommonModule],
})
export class BaseWorkspaceComponent {
  @Input({ required: true }) container!: WorkspaceContainer;
}
