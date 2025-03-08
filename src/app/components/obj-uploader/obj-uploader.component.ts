import { Component } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { ThreeSceneService } from '../../services/three-scene.service';
import { ThreeCanvasComponent } from '../../three-canvas/three-canvas.component';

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
      const scene = this.sceneService.getScene();
      const object = objLoader.parse(content as string);

      // Rotate model to align with the XY plane
      object.rotation.x = Math.PI / 2; // Rotate 90 degrees around X-axis

      // Compute model size AFTER rotation
      const boundingBox = new THREE.Box3().setFromObject(object);
      const size = boundingBox.getSize(new THREE.Vector3());
      const maxSize = Math.max(size.x, size.y, size.z);

      // Adjust grid and axis size based on model
      const threeCanvasComponent = new ThreeCanvasComponent(this.sceneService);
      threeCanvasComponent.updateGrid(scene, maxSize);

      object.position.set(0, 0, 0); // Keep object at origin
      scene.add(object);

      // Add XYZ Axis markers
      this.addAxisMarkers(scene, maxSize);
    };
    reader.readAsText(file);
  }

  private addAxisMarkers(scene: THREE.Scene, size: number): void {
    const axisGroup = new THREE.Group();

    // X-Axis (Red) -> Left/Right
    const xMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
    const xGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-size, 0, 0),
      new THREE.Vector3(size, 0, 0),
    ]);
    const xLine = new THREE.Line(xGeometry, xMaterial);
    axisGroup.add(xLine);

    // Y-Axis (Green) -> Up/Down
    const yMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -size, 0),
      new THREE.Vector3(0, size, 0),
    ]);
    const yLine = new THREE.Line(yGeometry, yMaterial);
    axisGroup.add(yLine);

    // Z-Axis (Blue) -> Front/Back
    const zMaterial = new THREE.LineBasicMaterial({ color: 0x0000ff });
    const zGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -size),
      new THREE.Vector3(0, 0, size),
    ]);
    const zLine = new THREE.Line(zGeometry, zMaterial);
    axisGroup.add(zLine);

    scene.add(axisGroup);
  }
}
