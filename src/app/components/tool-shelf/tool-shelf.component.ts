import { Component, inject, OnInit } from '@angular/core';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideExpand,
  lucideMousePointerClick,
  lucideMove,
  lucideRotateCw,
  lucideUndo2,
} from '@ng-icons/lucide';
import { NgClass } from '@angular/common';

export type TransformMode = 'cursor' | 'translate' | 'rotate' | 'scale';

interface ToolButton {
  mode: TransformMode;
  title: string;
  iconName: string;
}

@Component({
  selector: 'app-tool-shelf',
  templateUrl: './tool-shelf.component.html',
  imports: [NgIcon, NgClass],
  viewProviders: [
    provideIcons({
      lucideMousePointerClick,
      lucideMove,
      lucideRotateCw,
      lucideExpand,
      lucideUndo2,
    }),
  ],
})
export class ToolShelfComponent implements OnInit {
  activeMode: TransformMode = 'cursor';

  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneFacadeService = inject(SceneFacadeService);

  readonly tools: ToolButton[] = [
    { mode: 'cursor', title: 'Cursor', iconName: 'lucideMousePointerClick' },
    { mode: 'translate', title: 'Translate (Move)', iconName: 'lucideMove' },
    { mode: 'rotate', title: 'Rotate', iconName: 'lucideRotateCw' },
    { mode: 'scale', title: 'Scale', iconName: 'lucideExpand' },
  ];

  ngOnInit(): void {
    this.sceneFacadeService.getSelectedObject$.subscribe((object) => {
      if (object) this.setTransformMode(this.activeMode);
    });
  }

  setTransformMode(mode: TransformMode): void {
    this.activeMode = mode;
    this.objectSelectionService.setTransformMode(mode);
    this.sceneFacadeService.render();
  }

  resetTransform(): void {
    this.objectSelectionService.resetTransform(this.activeMode);
    this.sceneFacadeService.render();
  }
}
