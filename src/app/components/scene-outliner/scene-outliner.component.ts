import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import {
  SceneNode,
  SceneOutlinerService,
} from '../../services/scene-outliner.service';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { Subscription } from 'rxjs';
import { NgClass } from '@angular/common';

@Component({
  selector: 'app-scene-outliner',
  templateUrl: './scene-outliner.component.html',
  imports: [NgClass],
})
export class SceneOutlinerComponent implements OnInit, OnDestroy {
  sceneNodes: SceneNode[] = [];
  selectedNodeId: string | null = null;
  private subscriptions: Subscription[] = [];
  private outlinerService = inject(SceneOutlinerService);
  private sceneFacadeService = inject(SceneFacadeService);

  ngOnInit(): void {
    // Subscribe to scene nodes
    this.subscriptions.push(
      this.outlinerService.sceneNodes$.subscribe((nodes) => {
        this.sceneNodes = nodes;
      }),
    );

    // Subscribe to object selection
    this.subscriptions.push(
      this.sceneFacadeService.objectSelected.subscribe((obj) => {
        this.selectedNodeId = obj ? obj.uuid : null;
      }),
    );
  }

  onNodeSelect(nodeId: string): void {
    // Select the node in the outliner and scene
    this.outlinerService.selectNodeFromOutliner(
      nodeId,
      this.sceneFacadeService.scene,
    );
  }

  toggleVisibility(nodeId: string, event: MouseEvent): void {
    // Prevent node selection when toggling visibility
    event.stopPropagation();

    this.outlinerService.toggleVisibility(
      nodeId,
      this.sceneFacadeService.scene,
    );
  }

  ngOnDestroy(): void {
    // Clean up subscriptions
    this.subscriptions.forEach((sub) => sub.unsubscribe());
  }
}
