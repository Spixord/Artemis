import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';
import { ObjectSelectionService } from './object-selection.service';
import { SceneCoreService } from './scene-core.service';

export interface SceneNode {
  id: string;
  name: string;
  type: string;
  children: SceneNode[];
  visible: boolean;
  selectable: boolean;
  depth: number;
  object: THREE.Object3D;
}

@Injectable({
  providedIn: 'root',
})
export class SceneOutlinerService {
  private _sceneNodes = new BehaviorSubject<SceneNode[]>([]);
  public sceneNodes$ = this._sceneNodes.asObservable();

  private _selectedNodeId = new BehaviorSubject<string | null>(null);
  public selectedNodeId$ = this._selectedNodeId.asObservable();

  constructor(
    private sceneCore: SceneCoreService,
    private objectSelectionService: ObjectSelectionService,
  ) {}

  /**
   * Build a hierarchical representation of scene objects
   * @param scene The Three.js scene to parse
   */
  public buildSceneTree(scene: THREE.Scene): void {
    const rootNodes: SceneNode[] = [];

    const processObject = (
      obj: THREE.Object3D,
      depth: number = 0,
    ): SceneNode | null => {
      // Skip certain system objects or helpers
      if (obj.name.includes('gridHelper') || obj.name.includes('axesHelper')) {
        return null;
      }

      const children: SceneNode[] = obj.children
        .map((child) => processObject(child, depth + 1))
        .filter((node): node is SceneNode => node !== null);

      return {
        id: obj.uuid,
        name: obj.name || obj.type,
        type: obj.type,
        children: children,
        visible: obj.visible,
        selectable: obj instanceof THREE.Mesh,
        depth: depth,
        object: obj,
      };
    };

    // Process scene children
    scene.children.forEach((child) => {
      const node = processObject(child);
      if (node) {
        rootNodes.push(node);
      }
    });

    this._sceneNodes.next(rootNodes);
  }

  /**
   * Toggle object visibility
   * @param nodeId UUID of the object
   * @param scene The scene to modify
   */

  public selectNodeFromOutliner(nodeId: string, scene: THREE.Scene): void {
    // Find the object in the scene
    const targetObject = scene.getObjectByProperty('uuid', nodeId);

    if (targetObject) {
      // Use existing object selection mechanism
      this.objectSelectionService.selectObject(targetObject);

      // Update selected node ID
      this._selectedNodeId.next(nodeId);

      // Fix: Explicitly annotate the return type
      const updateSelection = (nodes: SceneNode[]): SceneNode[] => {
        return nodes.map((node) => ({
          ...node,
          selected: node.id === nodeId,
          children: updateSelection(node.children), // Recursive call
        }));
      };

      this._sceneNodes.next(updateSelection(this._sceneNodes.value));
    }
  }

  public toggleVisibility(nodeId: string, scene: THREE.Scene): void {
    const updateVisibility = (nodes: SceneNode[]) => {
      return nodes.map((node) => {
        if (node.id === nodeId) {
          const targetObject = scene.getObjectByProperty('uuid', nodeId);
          if (targetObject) {
            targetObject.visible = !targetObject.visible;
            node.visible = targetObject.visible;
          }

          // Recursively update children visibility
          node.children = updateVisibility(node.children);
        }
        return node;
      });
    };

    this._sceneNodes.next(updateVisibility(this._sceneNodes.value));
  }
}
