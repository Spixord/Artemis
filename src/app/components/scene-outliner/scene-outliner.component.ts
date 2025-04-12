import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import {
  SceneNode,
  SceneOutlinerService,
} from '../../services/scene-outliner.service';
import {BehaviorSubject, Subscription} from 'rxjs';
import {AsyncPipe, NgClass, NgStyle} from '@angular/common';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { SceneFacadeService } from '../../services/scene-facade.service';

@Component({
  selector: 'app-scene-outliner',
  templateUrl: './scene-outliner.component.html',
  standalone: true,
  imports: [NgClass, NgStyle, DragDropModule, AsyncPipe],
})
export class SceneOutlinerComponent implements OnInit, OnDestroy {
  flattenedNodes: SceneNode[] = [];
  private subscriptions: Subscription[] = [];
  private sceneOutlinerService = inject(SceneOutlinerService);
  sceneFacadeService = inject(SceneFacadeService);

  ngOnInit(): void {
    // Subscribe to flattened nodes for display
    this.subscriptions.push(
      this.sceneOutlinerService.flattenedNodes$.subscribe((nodes) => {
        this.flattenedNodes = nodes;
      }),
    );

    // Subscribe to selected node ID
    this.subscriptions.push(
      this.sceneFacadeService.objectSelected.subscribe((obj) => {
        this.sceneFacadeService.selectedNodeId.next(obj ? obj.uuid : null);
      }),
    );

    // Initial scene tree build
    this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
  }

  onNodeSelect(nodeId: string): void {
    // Select the node in the outliner and scene
    this.sceneOutlinerService.selectNodeFromOutliner(
      nodeId,
      this.sceneFacadeService.scene,
    );
  }

  toggleVisibility(nodeId: string, event: MouseEvent): void {
    // Prevent node selection when toggling visibility
    event.stopPropagation();

    this.sceneOutlinerService.toggleVisibility(
      nodeId,
      this.sceneFacadeService.scene,
    );
  }

  toggleExpand(nodeId: string, event: MouseEvent): void {
    // Prevent node selection when toggling expansion
    event.stopPropagation();

    this.sceneOutlinerService.toggleNodeExpanded(nodeId);
  }

  expandAll(): void {
    this.sceneOutlinerService.expandAllNodes();
  }

  collapseAll(): void {
    this.sceneOutlinerService.collapseAllNodes();
  }

  onDrop(event: CdkDragDrop<SceneNode[]>): void {
    if (event.previousIndex === event.currentIndex) return;

    const movedNode = this.flattenedNodes[event.previousIndex];
    const targetNode =
      event.currentIndex < this.flattenedNodes.length
        ? this.flattenedNodes[event.currentIndex]
        : null;

    // Don't allow dropping on self
    if (targetNode && movedNode.id === targetNode.id) return;

    // Get new parent ID based on drop target
    let newParentId: string | null = null;

    if (targetNode) {
      // If dropping on a node with children and it's expanded, make it a child of that node
      if (targetNode.children.length > 0 && targetNode.expanded) {
        newParentId = targetNode.id;
      } else {
        // Otherwise, make it a sibling (same parent)
        newParentId = targetNode.parentId || null;
      }
    }

    // Rearrange nodes
    this.sceneOutlinerService.rearrangeNodes(
      movedNode.id,
      newParentId,
      this.sceneFacadeService.scene,
    );
  }

  // Get node icon based on type
  getNodeIcon(node: SceneNode): string {
    const type = node.type.toLowerCase();

    if (type.includes('mesh')) return 'cube';
    if (type.includes('light')) return 'lightbulb';
    if (type.includes('camera')) return 'camera';
    if (type.includes('group')) return 'folder';
    if (type === 'material') return 'palette';

    return 'shape';
  }

  ngOnDestroy(): void {
    // Clean up subscriptions
    this.subscriptions.forEach((sub) => sub.unsubscribe());
  }
}
