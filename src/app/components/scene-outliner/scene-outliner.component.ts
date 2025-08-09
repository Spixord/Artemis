import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import {
  SceneNode,
  SceneOutlinerService,
} from '../../services/scene-outliner.service';
import { Subscription } from 'rxjs';
import { NgClass, NgStyle } from '@angular/common';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { ObjectSelectionService } from '../../services/object-selection.service';

@Component({
  selector: 'app-scene-outliner',
  templateUrl: './scene-outliner.component.html',
  standalone: true,
  imports: [NgClass, NgStyle, DragDropModule],
})
export class SceneOutlinerComponent implements OnInit, OnDestroy {
  toggleAll: boolean = true;
  flattenedNodes: SceneNode[] = [];
  private subscriptions: Subscription[] = [];
  private sceneOutlinerService = inject(SceneOutlinerService);
  private objectSelectionService = inject(ObjectSelectionService);
  sceneFacadeService = inject(SceneFacadeService);

  ngOnInit(): void {
    // Subscribe to flattened nodes for display
    this.subscriptions.push(
      this.sceneOutlinerService.flattenedNodes$.subscribe((nodes) => {
        this.flattenedNodes = nodes;
      }),
    );

    // Subscribe to objects deleted
    this.subscriptions.push(
      this.sceneFacadeService.objectsDeleted.subscribe(() => {
        // **MODIFIED: Reset global state tracking before rebuilding**
        this.sceneOutlinerService.resetGlobalStateTracking();
        this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
      }),
    );

    // Subscribe to object selection changes to sync outliner
    this.subscriptions.push(
      this.objectSelectionService
        .getSelectedObjects$()
        .subscribe((selectedObjects) => {
          this.sceneOutlinerService.updateSelectionFromObjectService(
            selectedObjects,
          );
        }),
    );

    // **NEW: Subscribe to global expand state changes**
    this.subscriptions.push(
      this.sceneOutlinerService.globalExpandState$.subscribe((isExpanded) => {
        this.toggleAll = isExpanded;
      }),
    );
  }

  onNodeSelect(nodeId: string, event?: MouseEvent): void {
    const isShiftHeld = event?.shiftKey || false;

    // Use the new toggle method that supports multi-select
    this.sceneOutlinerService.toggleNodeSelectionFromOutliner(
      nodeId,
      this.sceneFacadeService.scene,
      isShiftHeld,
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

  toggleAllCollections(): void {
    // **MODIFIED: Use the current state from service, not component state**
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

    if (type === 'model') return 'model';
    if (type.includes('mesh')) return 'cube';
    if (type.includes('light')) return 'lightbulb';
    if (type.includes('camera')) return 'camera';
    if (type.includes('group') || type.includes('group')) return 'folder';
    if (type === 'material') return 'palette';

    return 'shape';
  }

  ngOnDestroy(): void {
    // Clean up subscriptions
    this.subscriptions.forEach((sub) => sub.unsubscribe());
  }
}
