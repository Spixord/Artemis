import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';
import { ObjectSelectionService } from './object-selection.service';

export interface SceneNode {
  id: string;
  name: string;
  type: string;
  children: SceneNode[];
  visible: boolean;
  selectable: boolean;
  depth: number;
  object: THREE.Object3D;
  expanded?: boolean;
  materialInfo?: {
    name: string;
    color: string;
    type: string;
  };
  parentId?: string;
}

@Injectable({
  providedIn: 'root',
})
export class SceneOutlinerService {
  private _sceneNodes = new BehaviorSubject<SceneNode[]>([]);
  public sceneNodes$ = this._sceneNodes.asObservable();

  private _flattenedNodes = new BehaviorSubject<SceneNode[]>([]);
  public flattenedNodes$ = this._flattenedNodes.asObservable();

  private objectSelectionService = inject(ObjectSelectionService);

  /**
   * Build a hierarchical representation of scene objects
   * @param scene The Three.js scene to parse
   */
  public buildSceneTree(scene: THREE.Scene): void {
    const rootNodes: SceneNode[] = [];

    const processObject = (
      obj: THREE.Object3D,
      depth: number = 0,
      parentId?: string,
    ): SceneNode | null => {
      // Skip certain system objects or helpers
      if (
        !(obj as any).isUserModel &&
        !(obj instanceof THREE.Light) &&
        !(obj instanceof THREE.Camera) &&
        obj !== scene
      ) {
        return null;
      }

      // Process children first
      const childNodes: SceneNode[] = [];
      obj.children.forEach((child) => {
        const childNode = processObject(child, depth + 1, obj.uuid);
        if (childNode) {
          childNodes.push(childNode);
        }
      });

      // Create the node for this object
      const node: SceneNode = {
        id: obj.uuid,
        name: obj.name || obj.type,
        type: this.getObjectType(obj),
        children: childNodes,
        visible: obj.visible,
        selectable:
          obj instanceof THREE.Mesh ||
          obj instanceof THREE.Light ||
          obj instanceof THREE.Camera,
        depth: depth,
        object: obj,
        expanded: true, // Default to expanded
        parentId: parentId,
      };

      // Add material info for meshes
      if (obj instanceof THREE.Mesh && obj.material) {
        // Add material nodes as children
        this.addMaterialNodes(node, obj);
      }

      return node;
    };

    // Process scene children
    scene.children.forEach((child) => {
      const node = processObject(child);
      if (node) {
        rootNodes.push(node);
      }
    });

    this._sceneNodes.next(rootNodes);
    this.updateFlattenedNodes();
  }

  /**
   * Get a more descriptive object type
   */
  private getObjectType(obj: THREE.Object3D): string {
    if (obj instanceof THREE.Mesh) return 'Mesh';
    if (obj instanceof THREE.Group) return 'Group';
    if (obj instanceof THREE.PerspectiveCamera) return 'PerspectiveCamera';
    if (obj instanceof THREE.OrthographicCamera) return 'OrthographicCamera';
    if (obj instanceof THREE.DirectionalLight) return 'DirectionalLight';
    if (obj instanceof THREE.AmbientLight) return 'AmbientLight';
    if (obj instanceof THREE.PointLight) return 'PointLight';
    if (obj instanceof THREE.SpotLight) return 'SpotLight';
    return obj.type;
  }

  /**
   * Add material nodes as children
   */
  private addMaterialNodes(node: SceneNode, mesh: THREE.Mesh): void {
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];

    materials.forEach((material: THREE.Material, index) => {
      if (!material) return;

      const materialColor = this.getMaterialColor(material);

      // Create material node
      const materialNode: SceneNode = {
        id: material.uuid,
        name: material.name || `Material ${index + 1}`,
        type: 'Material',
        children: [],
        visible: true,
        selectable: true,
        depth: node.depth + 1,
        object: mesh, // Reference the parent mesh
        parentId: node.id,
        materialInfo: {
          name: material.name || `Material ${index + 1}`,
          color: materialColor,
          type: material.type,
        },
      };

      node.children.push(materialNode);
    });
  }

  /**
   * Get material color as hex string
   */
  private getMaterialColor(material: THREE.Material): string {
    // Handle different material types
    if ('color' in material) {
      return '#' + (material as THREE.MeshBasicMaterial).color.getHexString();
    }
    return '#ffffff'; // Default
  }

  /**
   * Toggle node expansion state
   */
  public toggleNodeExpanded(nodeId: string): void {
    const toggleExpansion = (nodes: SceneNode[]): SceneNode[] => {
      return nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            expanded: !node.expanded,
          };
        } else if (node.children && node.children.length > 0) {
          return {
            ...node,
            children: toggleExpansion(node.children),
          };
        }
        return node;
      });
    };

    this._sceneNodes.next(toggleExpansion(this._sceneNodes.value));
    this.updateFlattenedNodes();
  }

  /**
   * Expand all nodes
   */
  public expandAllNodes(): void {
    const expandAll = (nodes: SceneNode[]): SceneNode[] => {
      return nodes.map((node) => {
        return {
          ...node,
          expanded: true,
          children:
            node.children.length > 0 ? expandAll(node.children) : node.children,
        };
      });
    };

    this._sceneNodes.next(expandAll(this._sceneNodes.value));
    this.updateFlattenedNodes();
  }

  /**
   * Collapse all nodes
   */
  public collapseAllNodes(): void {
    const collapseAll = (nodes: SceneNode[]): SceneNode[] => {
      return nodes.map((node) => {
        return {
          ...node,
          expanded: false,
          children:
            node.children.length > 0
              ? collapseAll(node.children)
              : node.children,
        };
      });
    };

    this._sceneNodes.next(collapseAll(this._sceneNodes.value));
    this.updateFlattenedNodes();
  }

  /**
   * Update the flattened nodes list for UI display
   */
  private updateFlattenedNodes(): void {
    const flatNodes: SceneNode[] = [];

    const flattenNodes = (nodes: SceneNode[]) => {
      nodes.forEach((node) => {
        flatNodes.push(node);
        if (node.expanded && node.children.length > 0) {
          flattenNodes(node.children);
        }
      });
    };

    flattenNodes(this._sceneNodes.value);
    this._flattenedNodes.next(flatNodes);
  }

  /**
   * Toggle object visibility
   * @param nodeId UUID of the object
   * @param scene The scene to modify
   */
  public toggleVisibility(nodeId: string, scene: THREE.Scene): void {
    const updateVisibility = (nodes: SceneNode[]): SceneNode[] => {
      return nodes.map((node) => {
        if (node.id === nodeId) {
          const targetObject = scene.getObjectByProperty('uuid', nodeId);
          if (targetObject) {
            targetObject.visible = !targetObject.visible;
            node.visible = targetObject.visible;

            // Apply visibility to children recursively
            node.children = this.applyVisibilityToChildren(
              node.children,
              node.visible,
            );
          }
        } else if (node.children && node.children.length > 0) {
          node.children = updateVisibility(node.children);
        }
        return node;
      });
    };

    this._sceneNodes.next(updateVisibility(this._sceneNodes.value));
    this.updateFlattenedNodes();
  }

  /**
   * Apply visibility to all child nodes
   */
  private applyVisibilityToChildren(
    nodes: SceneNode[],
    visible: boolean,
  ): SceneNode[] {
    return nodes.map((node) => {
      // Update visibility in Three.js object
      if (node.object) {
        node.object.visible = visible;
      }

      // Update node and its children
      return {
        ...node,
        visible: visible,
        children: this.applyVisibilityToChildren(node.children, visible),
      };
    });
  }

  /**
   * Select a node from the outliner
   */
  public selectNodeFromOutliner(nodeId: string, scene: THREE.Scene): void {
    // Find the object in the scene
    const targetObject = scene.getObjectByProperty('uuid', nodeId);

    if (targetObject) {
      // Use existing object selection mechanism
      this.objectSelectionService.selectObject(targetObject);

      // Update selected node ID
      this.objectSelectionService.setSelectedObject(targetObject);

      // Update node selection state
      this._sceneNodes.next(
        this.updateSelectionState(this._sceneNodes.value, nodeId),
      );
      this.updateFlattenedNodes();
    }
  }

  /**
   * Update selection state in nodes
   */
  private updateSelectionState(
    nodes: SceneNode[],
    selectedId: string,
  ): SceneNode[] {
    return nodes.map((node) => ({
      ...node,
      selected: node.id === selectedId,
      children: this.updateSelectionState(node.children, selectedId),
    }));
  }

  /**
   * Rearrange node hierarchy
   * @param nodeId ID of the node to move
   * @param newParentId ID of the new parent node
   * @param scene The scene to modify
   */
  public rearrangeNodes(
    nodeId: string,
    newParentId: string | null,
    scene: THREE.Scene,
  ): void {
    const findNodeById = (nodes: SceneNode[], id: string): SceneNode | null => {
      for (const node of nodes) {
        if (node.id === id) return node;

        const found = findNodeById(node.children, id);
        if (found) return found;
      }
      return null;
    };

    const removeNodeById = (nodes: SceneNode[], id: string): SceneNode[] => {
      return nodes.filter((node) => {
        if (node.id === id) return false;
        node.children = removeNodeById(node.children, id);
        return true;
      });
    };

    // Find the node to move
    const nodeToMove = findNodeById(this._sceneNodes.value, nodeId);
    if (!nodeToMove) return;

    // Remove node from current position
    const updatedNodes = removeNodeById(this._sceneNodes.value, nodeId);

    // Add node to new position
    if (newParentId === null) {
      // Add to root level
      updatedNodes.push(nodeToMove);

      // Update Three.js scene
      if (nodeToMove.object.parent) {
        nodeToMove.object.parent.remove(nodeToMove.object);
      }
      scene.add(nodeToMove.object);
    } else {
      // Find the new parent node
      const addToParent = (nodes: SceneNode[]): SceneNode[] => {
        return nodes.map((node) => {
          if (node.id === newParentId) {
            // Update Three.js scene
            if (nodeToMove.object.parent) {
              nodeToMove.object.parent.remove(nodeToMove.object);
            }
            node.object.add(nodeToMove.object);

            // Update node hierarchy
            return {
              ...node,
              children: [
                ...node.children,
                { ...nodeToMove, parentId: newParentId, depth: node.depth + 1 },
              ],
            };
          } else if (node.children && node.children.length > 0) {
            return {
              ...node,
              children: addToParent(node.children),
            };
          }
          return node;
        });
      };

      this._sceneNodes.next(addToParent(updatedNodes));
    }

    // Rebuild the scene tree to update depths and hierarchy
    this.buildSceneTree(scene);
  }

  /**
   * Find node by ID
   */
  public findNodeById(nodeId: string): SceneNode | null {
    const findNode = (nodes: SceneNode[]): SceneNode | null => {
      for (const node of nodes) {
        if (node.id === nodeId) return node;

        if (node.children.length > 0) {
          const found = findNode(node.children);
          if (found) return found;
        }
      }
      return null;
    };

    return findNode(this._sceneNodes.value);
  }
}
