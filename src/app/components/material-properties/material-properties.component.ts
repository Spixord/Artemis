// material-properties.component.ts (refactored)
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
import { ViewportShadingService } from '@services/viewport-shading.service';
import { MaterialPropertiesFactoryService } from '@services/material-properties-factory.service';
import { MaterialProperty } from '@interfaces/material';
import { EnvironmentProperty } from '@interfaces/hdri-environment';
import { BaseMaterialPropertiesComponent } from '@components/material-properties/base-material-properties/base-material-properties.component';
import { MeshStandardMaterialPropertiesComponent } from '@components/material-properties/mesh-standard-material-properties/mesh-standard-material-properties.component';

@Component({
  selector: 'app-material-properties',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    BaseMaterialPropertiesComponent,
    MeshStandardMaterialPropertiesComponent,
  ],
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
  private readonly materialPropertiesFactory = inject(
    MaterialPropertiesFactoryService,
  );

  toggleProperties: boolean = false;
  isVisible = false;
  selectedObject: THREE.Object3D | null = null;

  // Property categories
  baseMaterialProperties: MaterialProperty[] = [];
  standardMaterialProperties: MaterialProperty[] = [];
  advancedMaterialProperties: MaterialProperty[] = [];
  environmentProperties: EnvironmentProperty[] = [];

  materialType = 'MeshStandardMaterial';
  showAdvanced = false;

  ngOnInit() {
    this.initializeSubscriptions();
  }

  private initializeSubscriptions(): void {
    this.selectedObjectSubscription =
      this.sceneFacadeService.getSelectedObject$.subscribe((object) => {
        this.selectedObject = object;
        this.updateMaterialProperties();
      });

    // Multi-selection subscription
    const multiSelectSubscription = this.objectSelection
      .getSelectedObjects$()
      .subscribe(() => this.updateMaterialProperties());

    // Environment config subscription
    this.environmentConfigSubscription =
      this.hdriService.environmentConfig$.subscribe((config) => {
        if (this.isVisible) {
          this.updateEnvironmentProperties(config);
        }
      });

    // Shading mode subscription
    const shadingModeSubscription =
      this.viewportShadingService.currentMode$.subscribe((mode) => {
        this.isVisible = mode === 'material';
        if (this.isVisible) {
          this.updateMaterialProperties();
        } else {
          this.onExitMaterialMode();
        }
      });

    // Debounced updates
    const debouncedMaterialUpdate = this.materialUpdateSubject
      .pipe(debounceTime(50))
      .subscribe(() => this.updateMaterialProperties());

    const debouncedPropertyUpdate = this.propertyUpdateSubject
      .pipe(debounceTime(10))
      .subscribe(() => this.updateMaterialProperties());

    // Add all subscriptions to main subscription for cleanup
    this.selectedObjectSubscription.add(multiSelectSubscription);
    this.selectedObjectSubscription.add(shadingModeSubscription);
    this.selectedObjectSubscription.add(debouncedMaterialUpdate);
    this.selectedObjectSubscription.add(debouncedPropertyUpdate);
  }

  toggleMaterialProperties(): void {
    this.toggleProperties = !this.toggleProperties;
  }

  private onExitMaterialMode(): void {
    try {
      this.resetAllProperties();
    } catch (error) {
      console.error('Failed to deinitialize material mode:', error);
    }
  }

  private resetAllProperties(): void {
    this.baseMaterialProperties = [];
    this.standardMaterialProperties = [];
    this.advancedMaterialProperties = [];
    this.environmentProperties = [];
  }

  private updateMaterialProperties(): void {
    this.resetAllProperties();
    this.editingMeshes = [];

    if (!this.isVisible) return;

    const selectedObjects = this.sceneFacadeService.getSelectedObjects() || [];
    if (selectedObjects.length === 0) return;

    this.collectEditingMeshes(selectedObjects);
    if (this.editingMeshes.length === 0) return;

    this.ensureMaterialExists();
    this.buildPropertiesFromMaterial();
  }

  private collectEditingMeshes(selectedObjects: THREE.Object3D[]): void {
    selectedObjects.forEach((obj: THREE.Object3D) => {
      if (obj instanceof THREE.Mesh) {
        this.editingMeshes.push(obj);
      } else {
        this.editingMeshes.push(...this.getAllMeshes(obj));
      }
    });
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

  private ensureMaterialExists(): void {
    const representativeMaterial = this.getRepresentativeMaterial();

    if (!representativeMaterial) {
      const sharedDefaultMaterial = this.materialService.createMaterial(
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

      this.editingMeshes.forEach((mesh) => {
        mesh.material = sharedDefaultMaterial;
      });
    }
  }

  private buildPropertiesFromMaterial(): void {
    const material = this.getRepresentativeMaterial();
    if (!material) return;

    this.materialType = material.constructor.name;

    const properties =
      this.materialPropertiesFactory.buildMaterialProperties(material);

    this.baseMaterialProperties = properties.base;
    this.standardMaterialProperties = properties.standard;
    this.advancedMaterialProperties = properties.advanced;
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

  private updateEnvironmentProperties(config: any): void {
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
        label: 'Show Background',
        key: 'showBackground',
        type: 'boolean',
        value: config.showBackground,
      },
    ];
  }

  // Event handlers for property updates
  onColorPropertyChange(event: { key: string; value: string }): void {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;
    const color = new THREE.Color(event.value);
    this.applyPropertyToAllMeshes(event.key, color);
    this.rebuildSceneTree();
  }

  onNumberPropertyChange(event: { key: string; value: number }): void {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;
    this.applyPropertyToAllMeshes(event.key, event.value);
    this.rebuildSceneTree();
  }

  onBooleanPropertyChange(event: { key: string; value: boolean }): void {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;
    this.applyPropertyToAllMeshes(event.key, event.value);
    this.rebuildSceneTree();
  }

  onEnvironmentPropertyChange(key: string, value: number | boolean): void {
    if (!this.isVisible) return;
    const config = { [key]: value };
    this.hdriService.updateEnvironmentConfig(config);
    this.materialService.updateAllMaterialsEnvironment();
    this.rebuildSceneTree();
  }

  private applyPropertyToAllMeshes(key: string, value: any): void {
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
  ): void {
    if (key === 'normalScale' && 'normalScale' in material) {
      (material as any).normalScale.set(value, value);
    } else {
      (material as any)[key] = value;
    }
  }

  onMaterialTypeChange(newType: string): void {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;

    const templateMaterial = this.materialService.createMaterial(newType);

    this.editingMeshes.forEach((mesh) => {
      let oldMaterial = mesh.material;

      if (Array.isArray(oldMaterial)) {
        mesh.material = oldMaterial.map(() => templateMaterial);
      } else {
        mesh.material = templateMaterial;
      }
    });

    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  resetMaterial(): void {
    if (this.editingMeshes.length === 0 || !this.isVisible) return;

    this.editingMeshes.forEach((mesh) => {
      let material = mesh.material;

      if (Array.isArray(material)) {
        material.forEach((mat) => {
          this.resetMaterialProperties(mat);
        });
      } else {
        this.resetMaterialProperties(material);
      }
    });

    this.updateMaterialProperties();
    this.rebuildSceneTree();
  }

  private resetMaterialProperties(material: THREE.Material): void {
    if ('color' in material) (material as any).color.setHex(0xffffff);
    if ('metalness' in material) (material as any).metalness = 0.0;
    if ('roughness' in material) (material as any).roughness = 0.5;
    if ('transparent' in material) (material as any).transparent = false;
    if ('opacity' in material) (material as any).opacity = 1.0;
    if ('emissive' in material) (material as any).emissive.setHex(0x000000);
    if ('emissiveIntensity' in material)
      (material as any).emissiveIntensity = 0;
    if ('flatShading' in material) (material as any).flatShading = false;
    material.needsUpdate = true;
  }

  private rebuildSceneTree(): void {
    this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
  }

  ngOnDestroy(): void {
    if (this.isVisible) {
      this.onExitMaterialMode();
    }

    this.selectedObjectSubscription?.unsubscribe();
    this.environmentConfigSubscription?.unsubscribe();
    this.materialUpdateSubject.complete();
    this.propertyUpdateSubject.complete();
  }
}
