import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { Mode } from '@core/mode/models/mode.model';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { texture, screenUV, uniform, depth, step, vec4, pass } from 'three/tsl';
import {sobel} from "three/examples/jsm/tsl/display/SobelOperatorNode.js";

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
  private selectedObjects: THREE.Object3D[] = [];

  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly modeManagerService = inject(ModeManagerService);

  private postProcessing: THREE.PostProcessing | null = null;
  private selectionRT: THREE.RenderTarget | null = null;

  private scene!: THREE.Scene;
  private camera!: THREE.Camera;
  private renderer!: THREE.Renderer;

  private readonly SELECTION_LAYER = 31;

  private depthMaterial = new THREE.MeshBasicNodeMaterial();

  constructor() {
    this.depthMaterial.colorNode = depth;
  }

  async init() {
    this.scene = this.sceneCoreService.scene;
    this.camera = this.sceneCoreService.camera;
    this.renderer = this.sceneCoreService.renderer;

    const size = this.renderer.getSize(new THREE.Vector2());

    this.selectionRT = new THREE.RenderTarget(size.x, size.y, {
      depthBuffer: true,
      samples: 1
    });

    this.postProcessing = new THREE.PostProcessing(this.renderer);

    const scenePass = pass(this.scene, this.camera);
    const selectionDepth = texture(this.selectionRT.texture, screenUV);

    const depthEdge = sobel(selectionDepth);

    const visibleColor = uniform(new THREE.Color(0xa100ff));

    const threshold = uniform(0.05);
    const edgeMask = step(threshold, depthEdge);

    const finalOutlineColor = visibleColor.mul(edgeMask);

    const outlineRGBA = vec4(finalOutlineColor.r, finalOutlineColor.g, finalOutlineColor.b, edgeMask);

    this.postProcessing.outputNode = scenePass.add(outlineRGBA);
  }

  private renderSelectionDepth() {
    if (!this.selectionRT) return;

    const originalMask = this.camera.layers.mask;

    this.camera.layers.set(this.SELECTION_LAYER);

    const oldOverride = this.scene.overrideMaterial;
    this.scene.overrideMaterial = this.depthMaterial;

    const previousTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.selectionRT);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    // Restore State
    this.renderer.setRenderTarget(previousTarget);
    this.scene.overrideMaterial = oldOverride;
    this.camera.layers.mask = originalMask;
  }

  public updateSelectionLayers(selected: THREE.Object3D[], deselected: THREE.Object3D[]) {
    for (const obj of selected) {
      obj.traverse(node => node.layers.enable(this.SELECTION_LAYER));
    }

    for (const obj of deselected) {
      obj.traverse(node => node.layers.disable(this.SELECTION_LAYER));
    }
  }

  public setSelectedObjects(objects: THREE.Object3D[]) {
    const deselected = this.selectedObjects.filter(obj => !objects.includes(obj));

    const newlySelected = objects.filter(obj => !this.selectedObjects.includes(obj));

    this.updateSelectionLayers(newlySelected, deselected);

    this.selectedObjects = [...objects];
  }

  public isActive(): boolean {
    return !!this.postProcessing;
  }

  public async render() {
    const renderer = this.sceneCoreService.renderer;
    if (!renderer || !this.postProcessing || this.modeManagerService.isMode(Mode.EDIT)) return;

    // renderer.render(
    //     this.sceneCoreService.scene,
    //     this.sceneCoreService.camera
    // );

    this.renderSelectionDepth();

    this.postProcessing.render();
  }

  public onWindowResize() {
    // Outline node handles internal RT resizing
  }
}
