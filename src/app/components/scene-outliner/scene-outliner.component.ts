import { Component, OnInit, OnDestroy } from '@angular/core';
import {
  SceneOutlinerService,
  SceneNode,
} from '../../services/scene-outliner.service';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { Subscription } from 'rxjs';
import { NgForOf } from '@angular/common';

@Component({
  selector: 'app-scene-outliner',
  template: `
    <div class="scene-outliner">
      <ng-container *ngFor="let node of sceneNodes">
        <div
          class="outliner-node"
          [class.selected]="node.selectable"
          [style.padding-left.px]="node.depth * 20"
          (click)="onNodeSelect(node.id)"
        >
          <span class="node-name" [class.selected]="node.id === selectedNodeId"
            >{{ node.name }} ({{ node.type }})</span
          >
          <button
            class="visibility-toggle"
            (click)="toggleVisibility(node.id, $event)"
          >
            {{ node.visible ? '👁️' : '🙈' }}
          </button>
        </div>
      </ng-container>
    </div>
  `,
  styles: [
    `
      .outliner-node {
        cursor: pointer;
        padding: 5px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        background-color: white;
      }

      .outliner-node:hover {
        background-color: #f0f0f0;
      }

      .node-name.selected {
        font-weight: bold;
        color: #8a2be2;
      }

      .outliner-node.selected {
        background-color: #e0e0e0;
        font-weight: bold;
      }
    `,
  ],
  imports: [NgForOf],
})
export class SceneOutlinerComponent implements OnInit, OnDestroy {
  sceneNodes: SceneNode[] = [];
  selectedNodeId: string | null = null;
  private subscriptions: Subscription[] = [];

  constructor(
    private outlinerService: SceneOutlinerService,
    private sceneFacadeService: SceneFacadeService,
  ) {}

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
