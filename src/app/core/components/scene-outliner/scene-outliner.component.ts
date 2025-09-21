import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import {
  SceneNode,
  SceneOutlinerService,
} from '@services/scene/scene-outliner.service';
import { Subscription } from 'rxjs';
import { NgClass, NgStyle } from '@angular/common';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideChevronDown,
  lucideChevronRight,
  lucideGroup,
} from '@ng-icons/lucide';

@Component({
  selector: 'app-scene-outliner',
  templateUrl: './scene-outliner.component.html',
  standalone: true,
  imports: [NgClass, NgStyle, DragDropModule, NgIcon],
  providers: [
    provideIcons({ lucideChevronDown, lucideChevronRight, lucideGroup }),
  ],
})
export class SceneOutlinerComponent implements OnInit, OnDestroy {
  toggleAll: boolean = true;
  flattenedNodes: SceneNode[] = [];
  private subscriptions: Subscription[] = [];
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneFacadeService = inject(SceneFacadeService);

  ngOnInit(): void {
    this.subscriptions.push(
      this.sceneOutlinerService.flattenedNodes$.subscribe((nodes) => {
        this.flattenedNodes = nodes;
      }),
    );

    this.subscriptions.push(
      this.sceneFacadeService.objectsDeleted.subscribe(() => {
        this.sceneOutlinerService.resetGlobalStateTracking();
        this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
      }),
    );

    this.subscriptions.push(
      this.objectSelectionService
        .getSelectedObjects$()
        .subscribe((selectedObjects) => {
          this.sceneOutlinerService.updateSelectionFromObjectService(
            selectedObjects,
          );
        }),
    );

    this.subscriptions.push(
      this.sceneOutlinerService.globalExpandState$.subscribe((isExpanded) => {
        this.toggleAll = isExpanded;
      }),
    );
  }

  onNodeSelect(nodeId: string, event?: MouseEvent): void {
    const isShiftHeld = event?.shiftKey || false;

    this.sceneOutlinerService.toggleNodeSelectionFromOutliner(
      nodeId,
      this.sceneFacadeService.scene,
      isShiftHeld,
    );
  }

  toggleVisibility(nodeId: string, event: MouseEvent): void {
    event.stopPropagation();

    this.sceneOutlinerService.toggleVisibility(
      nodeId,
      this.sceneFacadeService.scene,
    );
  }

  toggleExpand(nodeId: string, event: MouseEvent): void {
    event.stopPropagation();

    this.sceneOutlinerService.toggleNodeExpanded(nodeId);
  }

  toggleAllCollections(): void {
    const currentState = this.sceneOutlinerService.getGlobalExpandState();

    if (currentState) {
      this.sceneOutlinerService.collapseAllNodes();
    } else {
      this.sceneOutlinerService.expandAllNodes();
    }
  }

  onDrop(event: CdkDragDrop<SceneNode[]>): void {
    if (event.previousIndex === event.currentIndex) return;

    const movedNode = this.flattenedNodes[event.previousIndex];
    const targetNode =
      event.currentIndex < this.flattenedNodes.length
        ? this.flattenedNodes[event.currentIndex]
        : null;

    if (targetNode && movedNode.id === targetNode.id) return;

    let newParentId: string | null = null;

    if (targetNode) {
      if (targetNode.children.length > 0 && targetNode.expanded) {
        newParentId = targetNode.id;
      } else {
        newParentId = targetNode.parentId || null;
      }
    }

    this.sceneOutlinerService.rearrangeNodes(
      movedNode.id,
      newParentId,
      this.sceneFacadeService.scene,
    );
  }

  getNodeIcon(node: SceneNode): string {
    const type = node.type.toLowerCase();

    if (type === 'model') return 'model';
    if (type.includes('mesh')) return 'cube';
    if (type.includes('light')) return 'lightbulb';
    if (type.includes('camera')) return 'camera';
    if (type.includes('group') || type.includes('group')) return 'folder';
    if (type === 'material') return 'palette';

    return 'shape';
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((sub) => sub.unsubscribe());
  }
}
