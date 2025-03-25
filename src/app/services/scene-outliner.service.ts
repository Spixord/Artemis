import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';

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

  constructor() {}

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
