import { Component, inject, OnInit } from '@angular/core';
import { ObjectSelectionService } from '@services/object-selection.service';
import { SceneFacadeService } from '@services/scene-facade.service';
import { NgClass } from '@angular/common';
import { ViewportShadingComponent } from '@components/viewport-shading/viewport-shading.component';

export type TransformMode = 'cursor' | 'translate' | 'rotate' | 'scale';

@Component({
  selector: 'app-tool-shelf',
  templateUrl: './tool-shelf.component.html',
  imports: [NgClass, ViewportShadingComponent],
})
export class ToolShelfComponent implements OnInit {
  activeMode: TransformMode = 'cursor';
  hasSelectedObject = false;
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneFacadeService = inject(SceneFacadeService);

  ngOnInit(): void {
    // Subscribe to object selection events to enable/disable the toolbar
    this.sceneFacadeService.getSelectedObject$.subscribe((object) => {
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
