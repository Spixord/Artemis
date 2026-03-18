import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import * as THREE from 'three';
import { animationFrameScheduler, Subscription } from 'rxjs';
import { observeOn } from 'rxjs/operators';

interface TransformData {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
}

@Component({
  selector: 'app-transform-controls',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './transform-controls.component.html',
  styles: [
    `
      input[type='number'] {
        -moz-appearance: textfield;
      }

      input[type='number']::-webkit-outer-spin-button,
      input[type='number']::-webkit-inner-spin-button {
        -webkit-appearance: none;
        margin: 0;
      }
    `,
  ],
})
export class TransformControlsComponent implements OnInit, OnDestroy {
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneCoreService = inject(SceneCoreService);
  private subscriptions: Subscription[] = [];
  private animationFrameId: number | null = null;
  private isManualEditing = false;
  toggleProperties: boolean = false;

  selectedObjects: THREE.Object3D[] = [];

  transformData: TransformData = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };

  deltaTransform: TransformData = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };

  originalTransform: TransformData = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  };

  expandedSections = {
    transform: true,
    delta: true,
  };

  rotationMode = 'euler';
  uniformScale = false;

  ngOnInit(): void {
    // Subscribe to selected objects changes
    // const selectionSub = this.objectSelectionService
    //   .getSelectedObjects$()
    //   .pipe(observeOn(animationFrameScheduler))
    //   .subscribe((objects) => {
    //     this.selectedObjects = objects;
    //     this.updateTransformData();
    //     this.storeOriginalTransform();
    //   });
    //
    // this.subscriptions.push(selectionSub);

    // Start real-time updates
    this.startRealTimeUpdates();
  }

  ngOnDestroy() {
    this.subscriptions.forEach((sub) => sub.unsubscribe());
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
  }

  toggleTransformControls() {
    this.toggleProperties = !this.toggleProperties;
  }

  private startRealTimeUpdates() {
    const update = () => {
      if (!this.isManualEditing && this.selectedObjects.length > 0) {
        this.updateTransformData();
        this.calculateDelta();
      }
      this.animationFrameId = requestAnimationFrame(update);
    };

    this.animationFrameId = requestAnimationFrame(update);
  }

  private updateTransformData() {
    if (this.selectedObjects.length === 0) return;

    const primaryObject = this.selectedObjects[0];

    // Update position
    this.transformData.position = {
      x: primaryObject.position.x,
      y: primaryObject.position.y,
      z: primaryObject.position.z,
    };

    // Update rotation (convert from radians to degrees)
    this.transformData.rotation = {
      x: THREE.MathUtils.radToDeg(primaryObject.rotation.x),
      y: THREE.MathUtils.radToDeg(primaryObject.rotation.y),
      z: THREE.MathUtils.radToDeg(primaryObject.rotation.z),
    };

    // Update scale
    this.transformData.scale = {
      x: primaryObject.scale.x,
      y: primaryObject.scale.y,
      z: primaryObject.scale.z,
    };
  }

  private storeOriginalTransform() {
    if (this.selectedObjects.length === 0) return;

    const primaryObject = this.selectedObjects[0];

    this.originalTransform = {
      position: {
        x: primaryObject.position.x,
        y: primaryObject.position.y,
        z: primaryObject.position.z,
      },
      rotation: {
        x: THREE.MathUtils.radToDeg(primaryObject.rotation.x),
        y: THREE.MathUtils.radToDeg(primaryObject.rotation.y),
        z: THREE.MathUtils.radToDeg(primaryObject.rotation.z),
      },
      scale: {
        x: primaryObject.scale.x,
        y: primaryObject.scale.y,
        z: primaryObject.scale.z,
      },
    };

    // Reset delta
    this.deltaTransform = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    };
  }

  private calculateDelta() {
    this.deltaTransform.position = {
      x: this.transformData.position.x - this.originalTransform.position.x,
      y: this.transformData.position.y - this.originalTransform.position.y,
      z: this.transformData.position.z - this.originalTransform.position.z,
    };

    this.deltaTransform.rotation = {
      x: this.transformData.rotation.x - this.originalTransform.rotation.x,
      y: this.transformData.rotation.y - this.originalTransform.rotation.y,
      z: this.transformData.rotation.z - this.originalTransform.rotation.z,
    };

    this.deltaTransform.scale = {
      x: this.transformData.scale.x / this.originalTransform.scale.x,
      y: this.transformData.scale.y / this.originalTransform.scale.y,
      z: this.transformData.scale.z / this.originalTransform.scale.z,
    };
  }

  toggleSection(section: keyof typeof this.expandedSections) {
    this.expandedSections[section] = !this.expandedSections[section];
  }

  startManualEdit() {
    this.isManualEditing = true;
  }

  endManualEdit() {
    setTimeout(() => {
      this.isManualEditing = false;
    }, 100);
  }

  updatePosition(axis: 'x' | 'y' | 'z', event: Event) {
    const input = event.target as HTMLInputElement;
    const value = parseFloat(input.value) || 0;

    this.selectedObjects.forEach((object) => {
      object.position[axis] = value;
    });

    this.sceneCoreService.render();
  }

  updateRotation(axis: 'x' | 'y' | 'z', event: Event) {
    const input = event.target as HTMLInputElement;
    const degrees = parseFloat(input.value) || 0;
    const radians = THREE.MathUtils.degToRad(degrees);

    this.selectedObjects.forEach((object) => {
      object.rotation[axis] = radians;
    });

    this.sceneCoreService.render();
  }

  updateScale(axis: 'x' | 'y' | 'z', event: Event) {
    const input = event.target as HTMLInputElement;
    const value = parseFloat(input.value) || 1;

    if (this.uniformScale) {
      // Update all axes uniformly
      this.selectedObjects.forEach((object) => {
        const ratio = value / object.scale[axis];
        object.scale.multiplyScalar(ratio);
      });
    } else {
      // Update only the specific axis
      this.selectedObjects.forEach((object) => {
        object.scale[axis] = value;
      });
    }

    this.sceneCoreService.render();
  }

  onRotationModeChange() {
    // Implementation for quaternion mode can be added later
    console.log('Rotation mode changed to:', this.rotationMode);
  }

  getObjectDisplayName(object: THREE.Object3D): string {
    return object.name || `${object.type}_${object.id}`;
  }
}
