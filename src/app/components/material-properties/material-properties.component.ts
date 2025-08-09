import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import * as THREE from 'three';
import { SceneFacadeService } from '../../services/scene-facade.service';
import { ViewportService } from '../../services/viewport.service';
import { SceneOutlinerService } from '../../services/scene-outliner.service';
import { ObjectSelectionService } from '../../services/object-selection.service';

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
})
export class MaterialPropertiesComponent implements OnInit, OnDestroy {
  private selectedObjectSubscription: Subscription | null = null;
  private shadingModeSubscription: Subscription | null = null;
  private editingMeshes: THREE.Mesh[] = [];
  private viewportService = inject(ViewportService);
  private sceneFacadeService = inject(SceneFacadeService);
  private objectSelection = inject(ObjectSelectionService);
  private sceneOutlinerService = inject(SceneOutlinerService);
  toggleProperties: boolean = false;
  isVisible = false;
  selectedObject: THREE.Object3D | null = null;
  materialProperties: MaterialProperty[] = [];
  advancedProperties: MaterialProperty[] = [];
  materialType = 'MeshStandardMaterial';
  showAdvanced = false;

  ngOnInit() {
    // **FIX: Subscribe to selected objects changes (not just single object)**
    this.selectedObjectSubscription =
      this.sceneFacadeService.getSelectedObject$.subscribe((object) => {
        this.selectedObject = object;
        this.updateMaterialProperties();
      });

    // **FIX: Also listen to the full selection changes for multi-select**
    const multiSelectSubscription = this.objectSelection
      .getSelectedObjects$()
      .subscribe(() => {
        this.updateMaterialProperties();
      });

    // Add this subscription to cleanup
    this.selectedObjectSubscription.add(multiSelectSubscription);

    this.shadingModeSubscription = this.viewportService.shadingMode$.subscribe(
      (mode) => {
        this.isVisible = mode === 'material';
      },
    );
  }

  ngOnDestroy() {
    if (this.selectedObjectSubscription) {
      this.selectedObjectSubscription.unsubscribe();
    }
    if (this.shadingModeSubscription) {
      this.shadingModeSubscription.unsubscribe();
    }
  }

  toggleMaterialProperties() {
    this.toggleProperties = !this.toggleProperties;
  }

  // Add this helper method to rebuild scene tree when materials change
  private rebuildSceneTree() {
    // Rebuild the scene tree to reflect material changes
    this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
  }

  /**
   * Get all meshes from the selected object
   */
  private getAllMeshes(object: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];

    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        meshes.push(child);
      }
    });

    return meshes;
  }

  /**
   * Get the representative material from all meshes (uses first material as reference)
   */
  private getRepresentativeMaterial(): THREE.Material | null {
    if (this.editingMeshes.length === 0) return null;

    let material = this.editingMeshes[0].material;

    // Handle array of materials - use first material for editing
    if (Array.isArray(material)) {
      material = material[0];
    }

    return material;
  }

  private updateMaterialProperties() {
    this.materialProperties = [];
    this.advancedProperties = [];
    this.editingMeshes = [];

    // **FIX: Get ALL selected objects, not just the first one**
    const selectedObjects = this.sceneFacadeService.getSelectedObjects() || [];

    if (selectedObjects.length === 0) {
      return;
    }

    // Collect all meshes from all selected objects
    selectedObjects.forEach((obj: THREE.Object3D) => {
      if (obj instanceof THREE.Mesh) {
        // If it's already a mesh, add it directly
        this.editingMeshes.push(obj);
      } else {
        // If it's a group/model, get all meshes from it
        this.editingMeshes.push(...this.getAllMeshes(obj));
      }
    });

    if (this.editingMeshes.length === 0) {
      // No meshes found in the selected object(s)
      return;
    }

    // Use the first mesh's material as the representative material for the UI
    const representativeMaterial = this.getRepresentativeMaterial();

    // Create default material for all meshes if none exists
    if (!representativeMaterial) {
      const defaultMaterial = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        metalness: 0.0,
        roughness: 0.5,
      });

      // Apply default material to all meshes
      this.editingMeshes.forEach((mesh) => {
        mesh.material = defaultMaterial.clone();
      });
    }

    const material = this.getRepresentativeMaterial();
    if (!material) return;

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

  /**
   * Apply property update to all meshes in the selected object
   */
  private applyPropertyToAllMeshes(key: string, value: any) {
    this.editingMeshes.forEach((mesh) => {
      let material = mesh.material;

      if (Array.isArray(material)) {
        // Apply to all materials in the array
        material.forEach((mat) => {
          if (mat && key in mat) {
            this.setMaterialProperty(mat, key, value);
            mat.needsUpdate = true;
          }
        });
      } else {
        // Apply to single material
        if (material && key in material) {
          this.setMaterialProperty(material, key, value);
          material.needsUpdate = true;
        }
      }
    });
  }

  /**
   * Helper method to set material property with proper handling for special cases
   */
  private setMaterialProperty(
    material: THREE.Material,
    key: string,
    value: any,
  ) {
    if (key === 'normalScale' && 'normalScale' in material) {
      // Handle Vector2 property
      (material as any).normalScale.set(value, value);
    } else {
      (material as any)[key] = value;
    }
  }

  updateColorProperty(key: string, colorHex: string) {
    if (this.editingMeshes.length === 0) return;

    const color = new THREE.Color(colorHex);
    this.applyPropertyToAllMeshes(key, color);
    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  updateNumberProperty(key: string, value: number) {
    if (this.editingMeshes.length === 0) return;

    this.applyPropertyToAllMeshes(key, value);
    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  updateBooleanProperty(key: string, value: boolean) {
    if (this.editingMeshes.length === 0) return;

    this.applyPropertyToAllMeshes(key, value);
    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  onMaterialTypeChange(newType: string) {
    if (this.editingMeshes.length === 0) return;

    this.editingMeshes.forEach((mesh) => {
      let oldMaterial = mesh.material;

      if (Array.isArray(oldMaterial)) {
        // Handle array of materials
        const newMaterials = oldMaterial.map((mat) => {
          const newMat = this.createMaterialByType(newType);
          this.copyCommonProperties(mat, newMat);
          return newMat;
        });
        mesh.material = newMaterials;
      } else {
        // Handle single material
        const newMaterial = this.createMaterialByType(newType);
        this.copyCommonProperties(oldMaterial, newMaterial);
        mesh.material = newMaterial;
      }
    });

    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  /**
   * Create a new material based on type
   */
  private createMaterialByType(type: string): THREE.Material {
    switch (type) {
      case 'MeshStandardMaterial':
        return new THREE.MeshStandardMaterial();
      case 'MeshPhysicalMaterial':
        return new THREE.MeshPhysicalMaterial();
      case 'MeshBasicMaterial':
        return new THREE.MeshBasicMaterial();
      case 'MeshLambertMaterial':
        return new THREE.MeshLambertMaterial();
      case 'MeshPhongMaterial':
        return new THREE.MeshPhongMaterial();
      default:
        return new THREE.MeshStandardMaterial();
    }
  }

  /**
   * Copy common properties from old material to new material
   */
  private copyCommonProperties(
    oldMaterial: THREE.Material | null,
    newMaterial: THREE.Material,
  ) {
    if (!oldMaterial) return;

    // Copy common properties
    if ('color' in oldMaterial && 'color' in newMaterial) {
      (newMaterial as any).color.copy((oldMaterial as any).color);
    }

    if ('opacity' in oldMaterial && 'opacity' in newMaterial) {
      (newMaterial as any).opacity = (oldMaterial as any).opacity;
    }

    if ('transparent' in oldMaterial && 'transparent' in newMaterial) {
      (newMaterial as any).transparent = (oldMaterial as any).transparent;
    }
  }

  resetMaterial() {
    if (this.editingMeshes.length === 0) return;

    // Reset all meshes to default standard material
    this.editingMeshes.forEach((mesh) => {
      const defaultMaterial = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        metalness: 0.0,
        roughness: 0.5,
        transparent: false,
        opacity: 1.0,
        emissive: 0x000000,
        emissiveIntensity: 0,
        flatShading: false,
      });

      mesh.material = defaultMaterial;
    });

    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  getColorHex(color: THREE.Color): string {
    if (!color) return '#ffffff';
    return `#${color.getHexString()}`;
  }
}
