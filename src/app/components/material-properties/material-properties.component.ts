import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import * as THREE from 'three';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { ViewportService } from '../../services/viewport.service';
import { SceneOutlinerService } from '../../services/scene-outliner.service'; // Add this import

interface MaterialProperty {
  label: string;
  key: string;
  type: 'color' | 'number' | 'boolean' | 'texture';
  min?: number;
  max?: number;
  step?: number;
  value?: any;
}

@Component({
  selector: 'app-material-properties',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './material-properties.component.html',
  styles: [
    `
      .slider::-webkit-slider-thumb {
        appearance: none;
        height: 12px;
        width: 12px;
        border-radius: 50%;
        background: #9810fa;
        cursor: pointer;
        border: 2px solid #ffffff;
      }

      .slider::-moz-range-thumb {
        height: 12px;
        width: 12px;
        border-radius: 50%;
        background: #9810fa;
        cursor: pointer;
        border: 2px solid #ffffff;
      }

      input[type='color'] {
        -webkit-appearance: none;
        border: none;
        cursor: pointer;
      }

      input[type='color']::-webkit-color-swatch-wrapper {
        padding: 0;
      }

      input[type='color']::-webkit-color-swatch {
        border: 1px solid #9810fa;
        border-radius: 4px;
      }
    `,
  ],
})
export class MaterialPropertiesComponent implements OnInit, OnDestroy {
  toggleProperties: boolean = false;
  private selectedObjectSubscription: Subscription | null = null;
  private shadingModeSubscription: Subscription | null = null;
  private editingMesh: THREE.Mesh | null = null;
  private viewportService = inject(ViewportService);
  private sceneFacadeService = inject(SceneFacadeService);
  private sceneOutlinerService = inject(SceneOutlinerService); // Add this

  isVisible = false;
  selectedObject: THREE.Object3D | null = null;
  materialProperties: MaterialProperty[] = [];
  advancedProperties: MaterialProperty[] = [];
  materialType = 'MeshStandardMaterial';
  showAdvanced = false;

  ngOnInit() {
    // Subscribe to selected object changes
    this.selectedObjectSubscription =
      this.sceneFacadeService.getSelectedObject$.subscribe((object) => {
        this.selectedObject = object;
        this.updateMaterialProperties();
      });
    this.shadingModeSubscription = this.viewportService.shadingMode$.subscribe(
      (mode) => {
        this.isVisible = mode === 'material';
      },
    );
    // Listen for shading mode changes (you'll need to modify viewport-shading component to emit this)
    // For now, we'll check periodically or you can implement an EventEmitter in ViewportShadingComponent
  }

  ngOnDestroy() {
    if (this.selectedObjectSubscription) {
      this.selectedObjectSubscription.unsubscribe();
    }
    if (this.shadingModeSubscription) {
      this.shadingModeSubscription.unsubscribe();
    }
  }

  // Method to be called from parent component or viewport shading component
  updateVisibility(shadingMode: string) {
    this.isVisible = shadingMode === 'material';
  }

  toggleMaterialProperties() {
    this.toggleProperties = !this.toggleProperties;
  }

  // Add this helper method to rebuild scene tree when materials change
  private rebuildSceneTree() {
    // Rebuild the scene tree to reflect material changes
    this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
  }

  private updateMaterialProperties() {
    this.materialProperties = [];
    this.advancedProperties = [];

    if (!this.selectedObject) {
      return;
    }

    // **FIX: Find the first mesh in the selected object (handles Groups)**
    let targetMesh: THREE.Mesh | null = null;

    if (this.selectedObject instanceof THREE.Mesh) {
      // Direct mesh selection
      targetMesh = this.selectedObject;
    } else {
      // Search for first mesh in children (for Groups/OBJ files)
      this.selectedObject.traverse((child) => {
        if (child instanceof THREE.Mesh && !targetMesh) {
          targetMesh = child;
        }
      });
    }

    if (!targetMesh) {
      // No mesh found in the selected object
      return;
    }

    let material = targetMesh.material;

    // Handle array of materials - use first material for editing
    if (Array.isArray(material)) {
      material = material[0];
    }

    // Create default material if none exists
    if (!material) {
      const defaultMaterial = new THREE.MeshStandardMaterial({
        color: 0xaaaaaa,
        metalness: 0.0,
        roughness: 0.5,
      });
      targetMesh.material = defaultMaterial;
      material = defaultMaterial;
    }

    // Store reference to the actual mesh we're editing
    this.editingMesh = targetMesh;

    // Update material type
    this.materialType = material.constructor.name;

    // Base properties available for most materials
    if ('color' in material) {
      this.materialProperties.push({
        label: 'Base Color',
        key: 'color',
        type: 'color',
        value: (material as any).color,
      });
    }

    if ('opacity' in material) {
      this.materialProperties.push({
        label: 'Opacity',
        key: 'opacity',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.01,
        value: (material as any).opacity,
      });
    }

    if ('transparent' in material) {
      this.materialProperties.push({
        label: 'Transparent',
        key: 'transparent',
        type: 'boolean',
        value: (material as any).transparent,
      });
    }

    // Standard/Physical material properties
    if (
      material instanceof THREE.MeshStandardMaterial ||
      material instanceof THREE.MeshPhysicalMaterial
    ) {
      this.materialProperties.push(
        {
          label: 'Metalness',
          key: 'metalness',
          type: 'number',
          min: 0,
          max: 1,
          step: 0.01,
          value: material.metalness,
        },
        {
          label: 'Roughness',
          key: 'roughness',
          type: 'number',
          min: 0,
          max: 1,
          step: 0.01,
          value: material.roughness,
        },
      );

      if ('emissive' in material) {
        this.materialProperties.push({
          label: 'Emissive',
          key: 'emissive',
          type: 'color',
          value: (material as any).emissive,
        });
      }

      if ('emissiveIntensity' in material) {
        this.materialProperties.push({
          label: 'Emissive Intensity',
          key: 'emissiveIntensity',
          type: 'number',
          min: 0,
          max: 10,
          step: 0.1,
          value: (material as any).emissiveIntensity,
        });
      }

      // Advanced properties
      this.advancedProperties.push(
        {
          label: 'Environment Map Intensity',
          key: 'envMapIntensity',
          type: 'number',
          min: 0,
          max: 3,
          step: 0.1,
          value: material.envMapIntensity,
        },
        {
          label: 'Normal Scale',
          key: 'normalScale',
          type: 'number',
          min: 0,
          max: 2,
          step: 0.1,
          value: material.normalScale ? material.normalScale.x : 1,
        },
        {
          label: 'Wireframe',
          key: 'wireframe',
          type: 'boolean',
          value: material.wireframe,
        },
        {
          label: 'Flat Shading',
          key: 'flatShading',
          type: 'boolean',
          value: material.flatShading,
        },
      );
    }

    // Physical material specific properties
    if (material instanceof THREE.MeshPhysicalMaterial) {
      this.advancedProperties.push(
        {
          label: 'Clearcoat',
          key: 'clearcoat',
          type: 'number',
          min: 0,
          max: 1,
          step: 0.01,
          value: material.clearcoat,
        },
        {
          label: 'Clearcoat Roughness',
          key: 'clearcoatRoughness',
          type: 'number',
          min: 0,
          max: 1,
          step: 0.01,
          value: material.clearcoatRoughness,
        },
        {
          label: 'Transmission',
          key: 'transmission',
          type: 'number',
          min: 0,
          max: 1,
          step: 0.01,
          value: material.transmission,
        },
        {
          label: 'IOR',
          key: 'ior',
          type: 'number',
          min: 1,
          max: 2.333,
          step: 0.01,
          value: material.ior,
        },
      );
    }
  }

  updateColorProperty(key: string, colorHex: string) {
    if (!this.editingMesh) return;
    let material = this.editingMesh.material;

    if (Array.isArray(material)) {
      material = material[0];
    }

    if (material && key in material) {
      const color = new THREE.Color(colorHex);
      (material as any)[key] = color;
      material.needsUpdate = true;
      this.updateMaterialProperties();
      this.rebuildSceneTree(); // Add this line
    }
  }

  updateNumberProperty(key: string, value: number) {
    if (!this.editingMesh) return;
    let material = this.editingMesh.material;

    if (Array.isArray(material)) {
      material = material[0];
    }

    if (material && key in material) {
      if (key === 'normalScale' && 'normalScale' in material) {
        // Handle Vector2 property
        (material as any).normalScale.set(value, value);
      } else {
        (material as any)[key] = value;
      }
      material.needsUpdate = true;
      this.updateMaterialProperties();
      this.rebuildSceneTree(); // Add this line
    }
  }

  updateBooleanProperty(key: string, value: boolean) {
    if (!this.editingMesh) return;
    let material = this.editingMesh.material;

    if (Array.isArray(material)) {
      material = material[0];
    }

    if (material && key in material) {
      (material as any)[key] = value;
      material.needsUpdate = true;
      this.updateMaterialProperties();
      this.rebuildSceneTree(); // Add this line
    }
  }

  onMaterialTypeChange(newType: string) {
    if (!this.editingMesh) return;
    let oldMaterial = this.editingMesh.material;

    if (Array.isArray(oldMaterial)) {
      oldMaterial = oldMaterial[0];
    }

    // Create new material based on type
    let newMaterial: THREE.Material;

    switch (newType) {
      case 'MeshStandardMaterial':
        newMaterial = new THREE.MeshStandardMaterial();
        break;
      case 'MeshPhysicalMaterial':
        newMaterial = new THREE.MeshPhysicalMaterial();
        break;
      case 'MeshBasicMaterial':
        newMaterial = new THREE.MeshBasicMaterial();
        break;
      case 'MeshLambertMaterial':
        newMaterial = new THREE.MeshLambertMaterial();
        break;
      case 'MeshPhongMaterial':
        newMaterial = new THREE.MeshPhongMaterial();
        break;
      default:
        return;
    }

    // Copy common properties from old material
    if (oldMaterial && 'color' in oldMaterial && 'color' in newMaterial) {
      (newMaterial as any).color.copy((oldMaterial as any).color);
    }

    this.editingMesh.material = newMaterial;
    this.updateMaterialProperties();
    this.rebuildSceneTree(); // Add this line
  }

  resetMaterial() {
    if (!this.editingMesh) return;

    // Reset to default standard material
    this.editingMesh.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.0,
      roughness: 0.5,
      transparent: false,
      opacity: 1.0,
      emissive: 0x000000,
      emissiveIntensity: 0,
      flatShading: false,
    });

    this.updateMaterialProperties();
    this.rebuildSceneTree(); // Add this line
  }

  getColorHex(color: THREE.Color): string {
    if (!color) return '#aaaaaa';
    return `#${color.getHexString()}`;
  }
}
