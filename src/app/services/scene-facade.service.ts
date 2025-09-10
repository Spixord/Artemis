import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { Observable } from 'rxjs';

import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from './object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { OutlineEffectService } from './outline-effect.service';
import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
import { MaterialXUniformService } from '@app/materialx/services/materialx-uniforms.service';
import { MaterialXLightsService } from '@app/materialx/services/materialx-lights.service';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

@Injectable({
  providedIn: 'root',
})
export class SceneFacadeService {
  private _frame = 0;
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly outlineEffectService = inject(OutlineEffectService);
  private readonly keyboardShortcutsService = inject(KeyboardShortcutsService);
  private readonly materialXUniformService = inject(MaterialXUniformService);
  private readonly materialXLightsService = inject(MaterialXLightsService);

  public get sceneCore(): SceneCoreService {
    return this.sceneCoreService;
  }

  public get cameraControls(): CameraControlsService {
    return this.cameraControlsService;
  }

  public get sceneHelpers(): SceneHelpersService {
    return this.sceneHelpersService;
  }

  public get objectSelection(): ObjectSelectionService {
    return this.objectSelectionService;
  }

  public get sceneOutliner(): SceneOutlinerService {
    return this.sceneOutlinerService;
  }

  public get outlineEffect(): OutlineEffectService {
    return this.outlineEffectService;
  }

  public get keyboardShortcuts(): KeyboardShortcutsService {
    return this.keyboardShortcutsService;
  }

  public get scene(): THREE.Scene {
    return this.sceneCoreService.scene;
  }

  public get camera(): THREE.PerspectiveCamera {
    return this.sceneCoreService.camera;
  }

  public get orbitControls(): OrbitControls {
    return this.cameraControlsService.controls;
  }

  public get renderer(): THREE.WebGLRenderer {
    return this.sceneCoreService.renderer;
  }

  public get sceneReady$(): Observable<boolean> {
    return this.sceneCoreService.sceneReady$;
  }

  public get getSelectedObject$() {
    return this.objectSelectionService.getSelectedObject$();
  }

  public async initializeAll(container: HTMLElement): Promise<void> {
    this.keyboardShortcutsService.initializeKeyboardListeners();
    this.sceneCoreService.initScene(container);
    this.cameraControlsService.initControls();
    await this.sceneHelpersService.updateGrid();
    this.objectSelectionService.initialize();
    await this.initializeOutlineEffects(container);
  }

  public async initializeOutlineEffects(container: HTMLElement): Promise<void> {
    this.sceneReady$.subscribe(async (ready) => {
      if (ready) {
        await this.outlineEffectService.init(
          this.renderer,
          this.scene,
          this.camera,
          container.clientWidth,
          container.clientHeight,
        );
        this.updateSceneTree();

        this.objectSelectionService.getSelectedObjects$().subscribe(() => {
          this.render();
        });
      }
    });
  }

  public updateSceneTree(): void {
    this.sceneOutlinerService.resetGlobalStateTracking();
    this.sceneOutlinerService.buildSceneTree(this.scene);
  }

  public render(): void {
    this.updateTimeUniforms();
    this.updateScene();
    this.updateMaterialXUniforms();
    this.cameraControlsService.update();
    this.sceneCoreService.render();
    this.outlineEffectService.setSelectedObjects(
      this.objectSelectionService.getSelectedObjects(),
    );
    this.outlineEffectService.render();
    this.cameraControlsService.renderGizmo();
  }

  updateTimeUniforms() {
    this._frame++;

    const time = performance.now() / 1000.0;
    const frame = this._frame;

    this.scene.traverse((child: any) => {
      if (child.isMesh && child.material && child.material.uniforms) {
        const uniforms = child.material.uniforms;
        if (uniforms && typeof uniforms === 'object') {
          if (uniforms.u_time) uniforms.u_time.value = time;
          if (uniforms.u_frame) uniforms.u_frame.value = frame;
        }
      }
    });
  }

  private updateMaterialXUniforms(): void {
    this.scene.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        child.material instanceof THREE.RawShaderMaterial
      ) {
        this.materialXUniformService.updateObjectUniforms(
          child,
          child.material,
          this.camera,
        );
      }
    });
  }

  updateScene() {
    const bbox = new THREE.Box3().setFromObject(this.scene);
    const bsphere = new THREE.Sphere();
    bbox.getBoundingSphere(bsphere);

    let flipV = this.sceneCoreService.getFlipGeometryV;

    this.scene.traverse((child: any) => {
      if (child.isMesh) {
        if (!child.geometry.attributes.uv) {
          const posCount = child.geometry.attributes.position.count;
          const uvs = [];
          const pos = child.geometry.attributes.position.array;

          for (let i = 0; i < posCount; i++) {
            uvs.push((pos[i * 3] - bsphere.center.x) / bsphere.radius);
            uvs.push((pos[i * 3 + 1] - bsphere.center.y) / bsphere.radius);
          }

          child.geometry.setAttribute(
            'uv',
            new THREE.BufferAttribute(new Float32Array(uvs), 2),
          );
        } else if (flipV) {
          const uvCount = child.geometry.attributes.position.count;
          const uvs = child.geometry.attributes.uv.array;
          for (let i = 0; i < uvCount; i++) {
            uvs[i * 2 + 1] = 1.0 - uvs[i * 2 + 1];
          }
        }

        if (!child.geometry.attributes.normal) {
          child.geometry.computeVertexNormals();
        }

        if (child.geometry.getIndex()) {
          if (!child.geometry.attributes.tangent) {
            child.geometry.computeTangents();
          }
        }

        // Use default MaterialX naming convention.
        child.geometry.attributes.i_position =
          child.geometry.attributes.position;
        if (child.geometry.attributes.normal)
          child.geometry.attributes.i_normal = child.geometry.attributes.normal;
        if (child.geometry.attributes.tangent)
          child.geometry.attributes.i_tangent =
            child.geometry.attributes.tangent;
        if (child.geometry.attributes.color)
          child.geometry.attributes.i_color_0 = child.geometry.attributes.color;
        if (child.geometry.attributes.color_1)
          child.geometry.attributes.i_color_1 =
            child.geometry.attributes.color_1;
        if (child.geometry.attributes.uv)
          child.geometry.attributes.i_texcoord_0 = child.geometry.attributes.uv;
        if (child.geometry.attributes.uv1)
          child.geometry.attributes.i_texcoord_1 =
            child.geometry.attributes.uv1;
        if (child.geometry.attributes.uv2)
          child.geometry.attributes.i_texcoord_2 =
            child.geometry.attributes.uv2;
      }
    });

    // Update the background
    this.scene.background = this.materialXLightsService.getBackground;

    this.camera.updateProjectionMatrix();
    this.orbitControls.target = bsphere.center;
    this.orbitControls.update();
  }

  public get objectsDeleted(): EventEmitter<string[]> {
    return this.objectSelectionService.objectsDeleted;
  }

  public dispose(): void {
    this.objectSelectionService.clearSelection();
    this.cameraControlsService.dispose();
    this.sceneCoreService.dispose();
  }
}
