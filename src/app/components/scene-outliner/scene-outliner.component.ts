import { Component, OnInit, OnDestroy } from '@angular/core';
import {
  SceneOutlinerService,
  SceneNode,
} from '../../services/scene-outliner.service';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { Subscription } from 'rxjs';
import { NgForOf, NgTemplateOutlet } from '@angular/common';

@Component({
  selector: 'app-scene-outliner',
  template: `
    <div class="scene-outliner">
      <h3>Scene Hierarchy</h3>
      <ul class="node-list">
        <ng-container *ngFor="let node of sceneNodes">
          <li
            *ngTemplateOutlet="nodeTemplate; context: { $implicit: node }"
          ></li>
        </ng-container>
      </ul>
    </div>

    <ng-template #nodeTemplate let-node>
      <div
        class="node-item"
        [style.paddingLeft.px]="node.depth * 20"
        (click)="selectObject(node)"
      >
        <span
          class="visibility-toggle"
          (click)="toggleVisibility($event, node)"
        >
          {{ node.visible ? '👁️' : '🙈' }}
        </span>
        <span class="node-name" [class.selected]="node.id === selectedNodeId">
          {{ node.name }} ({{ node.type }})
        </span>
      </div>

      @if (node.children.length) {
        <ul class="node-children">
          <li *ngFor="let childNode of node.children">
            <ng-container
              *ngTemplateOutlet="
                nodeTemplate;
                context: { $implicit: childNode }
              "
            ></ng-container>
          </li>
        </ul>
      }
    </ng-template>
  `,
  styles: [
    `
      .scene-outliner {
        background-color: #f4f4f4;
        border: 1px solid #ddd;
        padding: 10px;
        max-height: 300px;
        overflow-y: auto;
      }

      .node-item {
        cursor: pointer;
        padding: 5px;
        display: flex;
        align-items: center;
      }

      .node-item:hover {
        background-color: #e0e0e0;
      }

      .visibility-toggle {
        margin-right: 10px;
        cursor: pointer;
      }

      .node-name.selected {
        font-weight: bold;
        color: #8a2be2;
      }

      .node-list {
        list-style: none;
        padding: 0;
        margin: 0;
      }

      .node-children {
        list-style: none;
        padding-left: 20px;
      }
    `,
  ],
  imports: [NgTemplateOutlet, NgForOf],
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

  ngOnDestroy(): void {
    this.subscriptions.forEach((sub) => sub.unsubscribe());
  }

  selectObject(node: SceneNode): void {
    if (node.selectable) {
      this.sceneFacadeService.scene.getObjectByProperty('uuid', node.id);
      this.sceneFacadeService.objectSelected.emit(node.object);
    }
  }

  toggleVisibility(event: MouseEvent, node: SceneNode): void {
    event.stopPropagation(); // Prevent object selection
    this.outlinerService.toggleVisibility(
      node.id,
      this.sceneFacadeService.scene,
    );
    this.sceneFacadeService.render();
  }
}
