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
  selected?: boolean;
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
  private _globalExpandState = new BehaviorSubject<boolean>(true);
  public globalExpandState$ = this._globalExpandState.asObservable();
  private _shouldRespectGlobalState = true;
  private objectSelectionService = inject(ObjectSelectionService);

  /**
   * Build a hierarchical representation of scene objects
   * @param scene The Three.js scene to parse
   */
  public buildSceneTree(scene: THREE.Scene): void {
    const rootNodes: SceneNode[] = [];
    const currentGlobalState = this._globalExpandState.value;

    const processObject = (
      obj: THREE.Object3D,
      depth: number = 0,
      parentId?: string,
    ): SceneNode | null => {
      // Skip objects that are not user models at the root level
      if (depth === 0 && !(obj as any).isUserModel) {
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

      // Determine if this object should be shown
      const isUserModel = (obj as any).isUserModel === true;
      const isImportantSystemObject = this.isImportantSystemObject(obj);

      if (!isUserModel && !isImportantSystemObject && depth > 0) {
        // For non-user objects that aren't important, only show if they have user model children
        if (childNodes.length === 0) {
          return null;
        }
      }

      // **MODIFIED: Respect global expand state for new nodes**
      const shouldExpand = this._shouldRespectGlobalState
        ? currentGlobalState
        : true;

      // Create the node for this object
      const node: SceneNode = {
        id: obj.uuid,
        name: this.getObjectDisplayName(obj),
        type: this.getObjectType(obj),
        children: childNodes,
        visible: obj.visible,
        selectable: this.isObjectSelectable(obj),
        depth: depth,
        object: obj,
        expanded: shouldExpand, // **MODIFIED: Use global state**
        parentId: parentId,
      };

      // Add material info for meshes
      if (obj instanceof THREE.Mesh && obj.material) {
        this.addMaterialNodes(node, obj);
      }

      return node;
    };

    // Process only user models and important system objects at root level
    scene.children.forEach((child) => {
      if ((child as any).isUserModel || this.isImportantSystemObject(child)) {
        const node = processObject(child);
        if (node) {
          rootNodes.push(node);
        }
      }
    });

    this._sceneNodes.next(rootNodes);
    this.updateFlattenedNodes();
  }

  /**
   * Expand all nodes and update global state
   */
  public expandAllNodes(): void {
    this._globalExpandState.next(true);
    this._shouldRespectGlobalState = true;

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
   * Collapse all nodes and update global state
   */
  public collapseAllNodes(): void {
    this._globalExpandState.next(false);
    this._shouldRespectGlobalState = true;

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
   * Toggle node expansion state (individual node toggle)
   */
  public toggleNodeExpanded(nodeId: string): void {
    // **MODIFIED: When user manually toggles a node, stop respecting global state**
    this._shouldRespectGlobalState = false;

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
   * Get current global expand state
   */
  public getGlobalExpandState(): boolean {
    return this._globalExpandState.value;
  }

  /**
   * Reset global state tracking (call this when rebuilding scene)
   */
  public resetGlobalStateTracking(): void {
    this._shouldRespectGlobalState = true;
  }

  /**
   * Check if an object is an important system object that should be shown
   */
  private isImportantSystemObject(obj: THREE.Object3D): string | boolean {
    return (
      obj instanceof THREE.Light ||
      obj instanceof THREE.Camera ||
      (obj.name && (obj.name.includes('Helper') || obj.name.includes('Grid')))
    );
  }

  /**
   * Check if an object is selectable
   */
  private isObjectSelectable(obj: THREE.Object3D): boolean {
    return (
      (obj as any).isUserModel === true ||
      obj instanceof THREE.Light ||
      obj instanceof THREE.Camera ||
      (obj instanceof THREE.Mesh && (obj.parent as any)?.isUserModel === true)
    );
  }

  /**
   * Get display name for an object
   */
  private getObjectDisplayName(obj: THREE.Object3D): string {
    if (obj.name && obj.name.trim() !== '') {
      return obj.name;
    }

    // For user models without names, use more descriptive names
    if ((obj as any).isUserModel) {
      if (obj instanceof THREE.Group) {
        return 'Model Group';
      } else if (obj instanceof THREE.Mesh) {
        return 'Model Mesh';
      }
    }

    return obj.type;
  }

  /**
   * Get a more descriptive object type
   */
  private getObjectType(obj: THREE.Object3D): string {
    if (obj instanceof THREE.Mesh) return 'Mesh';
    if (obj instanceof THREE.Group) {
      // Distinguish between user model groups and regular groups
      if ((obj as any).isUserModel) {
        return 'Model';
      }
      return 'Group';
    }
    if (obj instanceof THREE.PerspectiveCamera) return 'PerspectiveCamera';
    if (obj instanceof THREE.OrthographicCamera) return 'OrthographicCamera';
    if (obj instanceof THREE.DirectionalLight) return 'DirectionalLight';
    if (obj instanceof THREE.AmbientLight) return 'AmbientLight';
    if (obj instanceof THREE.PointLight) return 'PointLight';
    if (obj instanceof THREE.SpotLight) return 'SpotLight';
    if (obj instanceof THREE.HemisphereLight) return 'HemisphereLight';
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
   * Update outliner selection based on object selection service
   */
  public updateSelectionFromObjectService(
    selectedObjects: THREE.Object3D[],
  ): void {
    const selectedIds = selectedObjects.map((obj) => obj.uuid);

    const updateSelection = (nodes: SceneNode[]): SceneNode[] => {
      return nodes.map((node) => ({
        ...node,
        selected: selectedIds.includes(node.id),
        children: updateSelection(node.children),
      }));
    };

    this._sceneNodes.next(updateSelection(this._sceneNodes.value));
    this.updateFlattenedNodes();
  }

  /**
   * Handle multi-select from outliner (with Shift+click)
   */
  public toggleNodeSelectionFromOutliner(
    nodeId: string,
    scene: THREE.Scene,
    isShiftHeld: boolean,
  ): void {
    const targetObject = scene.getObjectByProperty('uuid', nodeId);
    if (!targetObject) return;

    // Get the selectable object (mesh or user model)
    let selectableObject = this.getSelectableObject(targetObject, scene);
    if (!selectableObject) return;

    if (isShiftHeld) {
      // Toggle selection
      this.objectSelectionService.toggleObjectSelection(selectableObject);
    } else {
      // Single selection
      this.objectSelectionService.selectObject(selectableObject);
    }
  }

  /**
   * Get the appropriate selectable object
   */
  private getSelectableObject(
    targetObject: THREE.Object3D,
    scene: THREE.Scene,
  ): THREE.Object3D | null {
    let selectableObject = targetObject;

    // If it's not a user model itself, find the parent user model
    if (!(targetObject as any).isUserModel) {
      let current = targetObject.parent;
      while (current && current !== scene) {
        if ((current as any).isUserModel) {
          selectableObject = current;
          break;
        }
        current = current.parent;
      }
    }

    // For individual mesh selection within a model
    if (
      targetObject instanceof THREE.Mesh &&
      (targetObject.parent as any)?.isUserModel
    ) {
      selectableObject = targetObject;
    }

    return selectableObject;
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
   * Select a node from the outliner (replace existing method)
   */
  public selectNodeFromOutliner(nodeId: string, scene: THREE.Scene): void {
    this.toggleNodeSelectionFromOutliner(nodeId, scene, false);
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
