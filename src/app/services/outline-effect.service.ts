import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';

@Injectable({ providedIn: 'root' })
export class OutlineEffectService {
  private composer!: EffectComposer;
  private outlinePass!: OutlinePass;

  init(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    this.outlinePass = new OutlinePass(
      new THREE.Vector2(width, height),
      scene,
      camera
    );
    this.outlinePass.edgeStrength = 3;
    this.outlinePass.edgeThickness = 1;
    this.outlinePass.visibleEdgeColor.set('#a100ff');
    this.outlinePass.hiddenEdgeColor.set('#190a05');
    this.composer.addPass(this.outlinePass);
  }

  setSelectedObjects(objects: THREE.Object3D[]) {
    if (this.outlinePass) {
      this.outlinePass.selectedObjects = objects;
    }
  }

  /**
   * Render the outline pass on top of renderer.
   */
  render() {
    if (!this.composer) return;

    const renderer = this.composer.renderer;
    const prev = renderer.autoClear;
    renderer.autoClear = false;
    this.composer.render();
    renderer.autoClear = prev;
  }

  onWindowResize(width: number, height: number) {
    if (!this.composer || !this.outlinePass) return;
    this.composer.setSize(width, height);
    this.outlinePass.resolution.set(width, height);
  }
}
