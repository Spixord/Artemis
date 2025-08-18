import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { debounceTime, Subject, Subscription } from 'rxjs';
import * as THREE from 'three';
import { SceneFacadeService } from '@services/scene-facade.service';
import { SceneOutlinerService } from '@services/scene-outliner.service';
import { ObjectSelectionService } from '@services/object-selection.service';
import { MaterialService } from '@services/material.service';
import { HDRIService } from '@services/hdri.service';
import { MaterialProperty } from '@interfaces/material';
import { EnvironmentProperty } from '@interfaces/hdri-environment';
import { ViewportShadingService } from '@services/viewport-shading.service';

@Component({
  selector: 'app-material-properties',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './material-properties.component.html',
})
export class MaterialPropertiesComponent implements OnInit, OnDestroy {
  private selectedObjectSubscription: Subscription | null = null;
  private environmentConfigSubscription: Subscription | null = null;
  private editingMeshes: THREE.Mesh[] = [];
  private materialUpdateSubject = new Subject<void>();
  private propertyUpdateSubject = new Subject<void>();

  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly objectSelection = inject(ObjectSelectionService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly materialService = inject(MaterialService);
  private readonly hdriService = inject(HDRIService);
  private readonly viewportShadingService = inject(ViewportShadingService);

  toggleProperties: boolean = false;
  isVisible = false;
  selectedObject: THREE.Object3D | null = null;
  materialProperties: MaterialProperty[] = [];
  advancedProperties: MaterialProperty[] = [];
  environmentProperties: EnvironmentProperty[] = [];
  materialType = 'MeshStandardMaterial';
  showAdvanced = false;

  ngOnInit() {
    this.selectedObjectSubscription =
      this.sceneFacadeService.getSelectedObject$.subscribe((object) => {
        this.selectedObject = object;
        this.updateMaterialProperties();
      });

    const multiSelectSubscription = this.objectSelection
      .getSelectedObjects$()
      .subscribe(() => {
        this.updateMaterialProperties();
      });

    this.selectedObjectSubscription.add(multiSelectSubscription);

    // Subscribe to HDRI environment config changes
    this.environmentConfigSubscription =
      this.hdriService.environmentConfig$.subscribe((config) => {
        if (this.isVisible) {
          this.updateEnvironmentProperties(config);
        }
      });

    const shadingModeSubscription =
      this.viewportShadingService.currentMode$.subscribe((mode) => {
        this.isVisible = mode === 'material';
        if (this.isVisible) {
          this.updateMaterialProperties();
        } else {
          this.onExitMaterialMode();
        }
      });

    this.selectedObjectSubscription.add(shadingModeSubscription);

    const modifiedMaterialSubscription =
      this.viewportShadingService.currentMode$.subscribe(() => {
        if (this.isVisible) {
          this.materialUpdateSubject.next();
        }
      });

    this.selectedObjectSubscription.add(modifiedMaterialSubscription);

    const debouncedMaterialUpdate = this.materialUpdateSubject
      .pipe(debounceTime(50))
      .subscribe(() => {
        this.updateMaterialProperties();
      });

    this.selectedObjectSubscription.add(debouncedMaterialUpdate);

    const debouncedPropertyUpdate = this.propertyUpdateSubject
      .pipe(debounceTime(10))
      .subscribe(() => {
        this.updateMaterialProperties();
      });

    this.selectedObjectSubscription.add(debouncedPropertyUpdate);
  }

  private onExitMaterialMode() {
    try {
      this.materialProperties = [];
      this.advancedProperties = [];
      this.environmentProperties = [];
    } catch (error) {
      console.error('Failed to deinitialize material mode:', error);
    }
  }

  toggleMaterialProperties() {
    this.toggleProperties = !this.toggleProperties;
  }

  private rebuildSceneTree() {
    this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
  }

  private getAllMeshes(object: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        meshes.push(child);
      }
    });
    return meshes;
  }

  private getRepresentativeMaterial(): THREE.Material | null {
    if (this.editingMeshes.length === 0) return null;

    const modifiedMaterial = this.viewportShadingService.getModifiedMaterial(
      this.editingMeshes[0],
    );
    if (modifiedMaterial) {
      return Array.isArray(modifiedMaterial)
        ? modifiedMaterial[0]
        : modifiedMaterial;
    }

    let material = this.editingMeshes[0].material;
    if (Array.isArray(material)) {
      material = material[0];
    }
    return material;
  }

  private updateMaterialProperties() {
    this.materialProperties = [];
    this.advancedProperties = [];
    this.editingMeshes = [];

    if (!this.isVisible) {
      return;
    }

    const selectedObjects = this.sceneFacadeService.getSelectedObjects() || [];

    if (selectedObjects.length === 0) {
      return;
    }

    selectedObjects.forEach((obj: THREE.Object3D) => {
      if (obj instanceof THREE.Mesh) {
        this.editingMeshes.push(obj);
      } else {
        this.editingMeshes.push(...this.getAllMeshes(obj));
      }
    });

    if (this.editingMeshes.length === 0) {
      return;
    }

    const representativeMaterial = this.getRepresentativeMaterial();

    if (!representativeMaterial) {
      const defaultMaterial = this.materialService.createMaterial(
        'MeshStandardMaterial',
        {
          color: 0xffffff,
          metalness: 0.0,
          roughness: 0.5,
        },
      );

      this.editingMeshes.forEach((mesh) => {
        mesh.material = defaultMaterial.clone();
      });
    }

    const material = this.getRepresentativeMaterial();
    if (!material) return;

    this.materialType = material.constructor.name;

    this.buildMaterialProperties(material);
  }

  private buildMaterialProperties(material: THREE.Material) {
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

  private updateEnvironmentProperties(config: any) {
    if (!this.isVisible) {
      this.environmentProperties = [];
      return;
    }

    this.environmentProperties = [
      {
        label: 'Environment Intensity',
        key: 'intensity',
        type: 'number',
        min: 0,
        max: 3,
        step: 0.1,
        value: config.intensity,
      },
      {
        label: 'Environment Rotation',
        key: 'rotation',
        type: 'number',
        min: 0,
        max: 360,
        step: 1,
        value: config.rotation,
      },
      {
        label: 'Background Intensity',
        key: 'backgroundIntensity',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.1,
        value: config.backgroundIntensity,
      },
      {
        label: 'Background Rotation',
        key: 'backgroundRotation',
        type: 'number',
        min: 0,
        max: 360,
        step: 1,
        value: config.backgroundRotation,
      },
      {
        label: 'Environment Strength',
        key: 'strength',
        type: 'number',
        min: 0,
        max: 3,
        step: 0.1,
        value: config.strength,
      },
      {
        label: 'World Opacity',
        key: 'worldOpacity',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.1,
        value: config.worldOpacity,
      },
      {
        label: 'Background Blur',
        key: 'blur',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.1,
        value: config.blur,
      },
      {
        label: 'Show Background',
        key: 'showBackground',
        type: 'boolean',
        value: config.showBackground,
      },
    ];
  }

  private applyPropertyToAllMeshes(key: string, value: any) {
    if (!this.isVisible) return;

    this.editingMeshes.forEach((mesh) => {
      let material = mesh.material;

      if (Array.isArray(material)) {
        material.forEach((mat) => {
          if (mat && key in mat) {
            this.setMaterialProperty(mat, key, value);
            mat.needsUpdate = true;
          }
        });
      } else {
        if (material && key in material) {
          this.setMaterialProperty(material, key, value);
          material.needsUpdate = true;
        }
      }

      this.viewportShadingService.updateModifiedMaterial(mesh, mesh.material);
    });

    this.propertyUpdateSubject.next();
  }

  private setMaterialProperty(
    material: THREE.Material,
    key: string,
    value: any,
  ) {
    if (key === 'normalScale' && 'normalScale' in material) {
      (material as any).normalScale.set(value, value);
    } else {
      (material as any)[key] = value;
    }
  }

  updateColorProperty(key: string, colorHex: string) {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;
    const color = new THREE.Color(colorHex);
    this.applyPropertyToAllMeshes(key, color);
    this.rebuildSceneTree();
  }

  updateNumberProperty(key: string, value: number) {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;
    this.applyPropertyToAllMeshes(key, value);
    this.rebuildSceneTree();
  }

  updateBooleanProperty(key: string, value: boolean) {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;
    this.applyPropertyToAllMeshes(key, value);
    this.rebuildSceneTree();
  }

  updateEnvironmentProperty(key: string, value: number | boolean) {
    if (!this.isVisible) return;
    const config = { [key]: value };
    this.hdriService.updateEnvironmentConfig(config);

    this.materialService.updateAllMaterialsEnvironment();

    this.rebuildSceneTree();
  }

  onMaterialTypeChange(newType: string) {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;

    this.editingMeshes.forEach((mesh) => {
      let oldMaterial = mesh.material;

      if (Array.isArray(oldMaterial)) {
        const newMaterials = oldMaterial.map((mat) => {
          const newMat = this.materialService.createMaterial(newType);
          this.materialService.copyCommonProperties(mat, newMat);
          this.materialService.releaseMaterial(mat);
          return newMat;
        });
        mesh.material = newMaterials;
      } else {
        const newMaterial = this.materialService.createMaterial(newType);
        this.materialService.copyCommonProperties(oldMaterial, newMaterial);
        this.materialService.releaseMaterial(oldMaterial);
        mesh.material = newMaterial;
      }
    });

    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  resetMaterial() {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;

    this.editingMeshes.forEach((mesh) => {
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((mat) =>
            this.materialService.releaseMaterial(mat),
          );
        } else {
          this.materialService.releaseMaterial(mesh.material);
        }
      }

      const defaultMaterial = this.materialService.createMaterial(
        'MeshStandardMaterial',
        {
          color: 0xffffff,
          metalness: 0.0,
          roughness: 0.5,
          transparent: false,
          opacity: 1.0,
          emissive: 0x000000,
          emissiveIntensity: 0,
          flatShading: false,
        },
      );

      mesh.material = defaultMaterial;
    });

    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  resetEnvironment() {
    if (!this.isVisible) return;
    this.hdriService.resetToDefaultEnvironment();

    this.materialService.updateAllMaterialsEnvironment();

    this.rebuildSceneTree();
  }

  getColorHex(color: THREE.Color): string {
    if (!color) return '#ffffff';
    return `#${color.getHexString()}`;
  }

  ngOnDestroy() {
    if (this.isVisible) {
      this.onExitMaterialMode();
    }

    if (this.selectedObjectSubscription) {
      this.selectedObjectSubscription.unsubscribe();
    }
    if (this.environmentConfigSubscription) {
      this.environmentConfigSubscription.unsubscribe();
    }
    this.materialUpdateSubject.complete();
    this.propertyUpdateSubject.complete();
  }
}
