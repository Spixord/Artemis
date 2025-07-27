import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { TransformMode } from '../components/tool-shelf/tool-shelf.component';
import { BehaviorSubject, debounceTime, Subject } from 'rxjs';
import { ContextMenuService } from './context-menu.service';
import { OutlineEffectService } from './outline-effect.service';
import { ContextMenuItem } from '../components/context-menu/context-menu.component';

@Injectable({
  providedIn: 'root',
})
export class ObjectSelectionService {
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectedObject = new BehaviorSubject<THREE.Object3D | null>(null);
  private originalMaterials = new Map();
  private transformControls!: TransformControls;

  private originalPosition: THREE.Vector3 = new THREE.Vector3();
  private originalRotation: THREE.Euler = new THREE.Euler();
  private originalScale: THREE.Vector3 = new THREE.Vector3(1, 1, 1);

  public deleteRequested = new EventEmitter<THREE.Object3D>();

  private draggingChangedSubject = new Subject<boolean>();
  private isDragging = false;
  private lockSelection = false;
  private ignoreNextClick = false;
  private mouseDownPosition: { x: number; y: number } | null = null;

  private sceneCoreService = inject(SceneCoreService);
  private cameraControlsService = inject(CameraControlsService);
  private contextMenuService = inject(ContextMenuService);
  private outlineEffectService = inject(OutlineEffectService);

  public initialize(): void {
    this.transformControls = new TransformControls(
      this.sceneCoreService.camera,
      this.sceneCoreService.renderer.domElement,
    );

    // Remove gizmo extension lines to avoid clipping
    const tc: any = this.transformControls;
    const helperMap: Record<string, THREE.Object3D> = tc._gizmo.helper;
    Object.values(helperMap).forEach((group: any) => {
      if (typeof group.clear === 'function') {
        group.clear();
      } else {
        while (group.children.length) {
          group.remove(group.children[0]);
        }
      }
    });

    const helper = this.transformControls.getHelper();
    if (helper) {
      let depth = 0;
      const originalUpdateMatrixWorld = helper.updateMatrixWorld.bind(helper);
      helper.updateMatrixWorld = (force?: boolean) => {
        depth++;
        try {
          if (depth > 20) {
            return;
          }
          originalUpdateMatrixWorld(force);
        } finally {
          depth--;
        }
      };
    }

    this.draggingChangedSubject
      .pipe(debounceTime(200))
      .subscribe((dragging) => {
        if (!dragging) {
          this.lockSelection = false;
        }
      });

    this.transformControls.addEventListener('change', () => {
      this.sceneCoreService.render();
    });

    this.transformControls.addEventListener('dragging-changed', (event) => {
      const dragEvent = event as { value: boolean };
      this.isDragging = dragEvent.value;

      if (event.value) {
        this.lockSelection = true;
      }

      this.draggingChangedSubject.next(this.isDragging);

      this.cameraControlsService.controls.enabled = !event.value;
    });

    this.transformControls.setMode('translate');

    this.sceneCoreService.renderer.domElement.addEventListener(
      'mousedown',
      (event) => this.onMouseDown(event),
    );

    this.sceneCoreService.renderer.domElement.addEventListener(
      'mouseup',
      (event) => this.onMouseUp(event),
    );

    this.sceneCoreService.renderer.domElement.addEventListener(
      'click',
      (event) => this.onMouseClick(event),
    );

    this.sceneCoreService.renderer.domElement.addEventListener(
      'contextmenu',
      (e) => this.onMouseRightClick(e),
    );

    this.contextMenuService.menuClosed.subscribe(() => {
      this.clearSelection();
    });
  }

  /** Set the transform control mode */
  public setTransformMode(mode: TransformMode): void {
    if (this.transformControls) {
      this.transformControls.setMode(mode);
    }
  }

  /** Reset the current transform based on mode */
  public resetTransform(mode: TransformMode): void {
    const object = this.getSelectedObject();
    if (!object) return;

    switch (mode) {
      case 'translate':
        object.position.copy(this.originalPosition);
        break;
      case 'rotate':
        object.rotation.copy(this.originalRotation);
        break;
      case 'scale':
        object.scale.copy(this.originalScale);
        break;
    }

    this.sceneCoreService.render();
  }

  private onMouseDown(event: MouseEvent): void {
    this.mouseDownPosition = { x: event.clientX, y: event.clientY };
  }

  private onMouseUp(event: MouseEvent): void {
    if (!this.mouseDownPosition) return;

    const dx = event.clientX - this.mouseDownPosition.x;
    const dy = event.clientY - this.mouseDownPosition.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    // Consider it a drag if movement exceeds 5 pixels
    if (distance > 5) {
      this.ignoreNextClick = true;
    }

    this.mouseDownPosition = null;
  }

  /** Handle mouse click for object selection */
  private onMouseClick(event: MouseEvent): void {
    if (this.isDragging || this.lockSelection || this.ignoreNextClick) {
      this.ignoreNextClick = false;
      return;
    }

    const rect =
      this.sceneCoreService.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.sceneCoreService.camera);

    const intersects = this.raycaster.intersectObjects(
      this.sceneCoreService.scene.children,
      true,
    );

    this.clearSelection();

    if (intersects.length > 0) {
      const selectedObject = intersects.find((obj) => {
        // Find the top-level parent to check if it's a user model
        let topParent = obj.object;
        while (
          topParent.parent &&
          topParent.parent !== this.sceneCoreService.scene
        ) {
          topParent = topParent.parent;
        }
        return (
          obj.object.type === 'Mesh' && (topParent as any).isUserModel === true
        );
      });

      if (selectedObject) {
        let topObject = selectedObject.object;
        while (
          topObject.parent &&
          topObject.parent !== this.sceneCoreService.scene
        ) {
          topObject = topObject.parent;
        }
        this.selectObject(topObject);
      } else {
        this.clearSelection();
      }
    }
  }

  private onMouseRightClick(event: MouseEvent): void {
    event.preventDefault();

    this.contextMenuService.close();

    const rect =
      this.sceneCoreService.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.sceneCoreService.camera);

    const hits = this.raycaster.intersectObjects(
      this.sceneCoreService.scene.children,
      true,
    );
    const pick = hits.find((i) => {
      // Find the top-level parent to check if it's a user model
      let topParent = i.object;
      while (
        topParent.parent &&
        topParent.parent !== this.sceneCoreService.scene
      ) {
        topParent = topParent.parent;
      }
      return (
        i.object.type === 'Mesh' && (topParent as any).isUserModel === true
      );
    });

    if (!pick) {
      return;
    }

    let top = pick.object as THREE.Object3D;
    while (top.parent && top.parent !== this.sceneCoreService.scene) {
      top = top.parent;
    }

    this.outlineEffectService.setSelectedObjects([top]);

    const items: ContextMenuItem[] = [
      {
        label: 'Delete',
        action: () => {
          this.deleteRequested.emit(top);
          this.contextMenuService.close();
        },
      },
    ];

    this.contextMenuService.openContextMenu(event, items);
  }

  /** Select an object and highlight it */
  public selectObject(object: THREE.Object3D): void {
    if (this.getSelectedObject() === object) return;

    this.setSelectedObject(object);

    this.originalPosition.copy(object.position);
    this.originalRotation.copy(object.rotation);
    this.originalScale.copy(object.scale);

    this.updateTransformControls();
    this.sceneCoreService.render();
  }

  /** Clear the current selection */
  public clearSelection(): void {
    const object = this.getSelectedObject();
    if (object) {
      object.traverse((child) => {
        if (
          child instanceof THREE.Mesh &&
          this.originalMaterials.has(child.uuid)
        ) {
          child.material = this.originalMaterials.get(child.uuid);
          this.originalMaterials.delete(child.uuid);
        }
      });
    }

    this.setSelectedObject(null);
    this.updateTransformControls();
    this.sceneCoreService.render();
  }

  /** Update transform controls to attach to selected object */
  private updateTransformControls(): void {
    if (this.selectedObject.value) {
      this.transformControls.attach(this.selectedObject.value);

      const helper = this.transformControls.getHelper();
      if (!this.sceneCoreService.scene.children.includes(helper)) {
        this.sceneCoreService.scene.add(helper);
      }
    } else {
      this.transformControls.detach();
      const helper = this.transformControls.getHelper();
      this.sceneCoreService.scene.remove(helper);
    }

    this.sceneCoreService.render();
  }

  /** Get the currently selected object */
  public getSelectedObject(): THREE.Object3D | null {
    return this.selectedObject.value;
  }

  public getSelectedObject$() {
    return this.selectedObject.asObservable();
  }

  public setSelectedObject(value: THREE.Object3D | null): void {
    this.selectedObject.next(value);
  }
}
