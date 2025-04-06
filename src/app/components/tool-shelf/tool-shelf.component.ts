import { Component, OnInit } from '@angular/core';
import { ObjectSelectionService } from '../../services/object-selection.service';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { NgSwitch } from '@angular/common';

export type TransformMode = 'translate' | 'rotate' | 'scale';

@Component({
  selector: 'app-tool-shelf',
  templateUrl: './tool-shelf.component.html',
  styleUrls: ['./tool-shelf.component.css'],
})
export class ToolShelfComponent implements OnInit {
  activeMode: TransformMode = 'translate';
  hasSelectedObject = false;

  constructor(
    private objectSelectionService: ObjectSelectionService,
    private sceneFacadeService: SceneFacadeService,
  ) {}

  ngOnInit(): void {
    // Subscribe to object selection events to enable/disable the toolbar
    this.sceneFacadeService.objectSelected.subscribe((object) => {
      this.hasSelectedObject = !!object;
      if (object) {
        this.setTransformMode(this.activeMode);
      }
    });
  }

  /**
   * Set the transform control mode (translate, rotate, scale)
   */
  setTransformMode(mode: TransformMode): void {
    this.activeMode = mode;
    this.objectSelectionService.setTransformMode(mode);

    // Render the scene after changing the transform mode
    this.sceneFacadeService.render();
  }

  /**
   * Reset the object's position, rotation, or scale depending on the current mode
   */
  resetTransform(): void {
    this.objectSelectionService.resetTransform(this.activeMode);
    this.sceneFacadeService.render();
  }
}
