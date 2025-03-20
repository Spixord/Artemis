import { Component } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { ThreeSceneService } from '../../services/three-scene.service';
import {TransformControls} from 'three/examples/jsm/controls/TransformControls.js';

@Component({
  selector: 'app-obj-uploader',
  templateUrl: './obj-uploader.component.html',
  styleUrls: ['./obj-uploader.component.css'],
})
export class ObjUploaderComponent {
  constructor(private sceneService: ThreeSceneService) {}

  onFileSelected(event: any): void {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result;
      if (!content) return;

      const objLoader = new OBJLoader();
      const scene = this.sceneService.scene;

      try {
        const object = objLoader.parse(content as string);

        // Apply material if not present
        object.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            if (!mesh.material) {
              mesh.material = new THREE.MeshStandardMaterial({
                color: 0xaaaaaa, // Default gray color
                metalness: 0.3,
                roughness: 0.8,
              });
            }
          }
        });

        // Rotate model to align with the XY plane
        object.rotation.x = Math.PI / 2;

        // Compute model size AFTER rotation
        const boundingBox = new THREE.Box3().setFromObject(object);
        const size = boundingBox.getSize(new THREE.Vector3());
        const maxSize = Math.max(size.x, size.y, size.z);

        // ✅ Update grid size
        this.sceneService.updateGrid(maxSize);

        object.position.set(0, 0, 0);
        scene.add(object);

        // Add lights for better shading
        this.addLights(scene);

        // Add XYZ Axis markers
        this.addAxisMarkers(maxSize);

        // ✅ Add TransformControls
      const controls = new TransformControls(this.sceneService.camera, this.sceneService.renderer.domElement);
      controls.attach(object);

      const gizmo = controls.getHelper();
      scene.add( gizmo );

      // Enable interaction only when user is dragging
      controls.addEventListener('dragging-changed', (event) => {
        this.sceneService.controls.enabled = !event.value;
      });

      } catch (error) {
        console.error('Error parsing OBJ file:', error);
      }

    };
    reader.readAsText(file);
  }

  private addLights(scene: THREE.Scene): void {
    // Remove existing lights
    scene.children = scene.children.filter((obj) => !(obj instanceof THREE.Light));

    // Ambient Light for soft illumination
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    // Directional Light for shadows and highlights
    const dirLight = new THREE.DirectionalLight(0xffffff, 1);
    dirLight.position.set(5, 5, 5);
    dirLight.castShadow = true;
    scene.add(dirLight);
  }

  private addAxisMarkers(size: number): void {
    const scene = this.sceneService.scene;
    const axisGroup = new THREE.Group();

    // X-Axis (Red)
    const xMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
    const xGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-size, 0, 0),
      new THREE.Vector3(size, 0, 0),
    ]);
    axisGroup.add(new THREE.Line(xGeometry, xMaterial));

    // Y-Axis (Green)
    const yMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -size, 0),
      new THREE.Vector3(0, size, 0),
    ]);
    axisGroup.add(new THREE.Line(yGeometry, yMaterial));

    // Z-Axis (Blue)
    const zMaterial = new THREE.LineBasicMaterial({ color: 0x0000ff });
    const zGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -size),
      new THREE.Vector3(0, 0, size),
    ]);
    axisGroup.add(new THREE.Line(zGeometry, zMaterial));

    scene.add(axisGroup);
  }
}
