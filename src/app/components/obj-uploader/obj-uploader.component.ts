import { Component } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { SceneCoreService } from '../../services/scene-core.service';
import { SceneHelpersService } from '../../services/scene-helpers.service';
import { SceneFacadeService } from '../../services/scene-facade.service';

@Component({
  selector: 'app-obj-uploader',
  templateUrl: './obj-uploader.component.html',
  styleUrls: ['./obj-uploader.component.css'],
})
export class ObjUploaderComponent {
  constructor(
    private sceneCoreService: SceneCoreService,
    private sceneHelpersService: SceneHelpersService,
    private sceneFacadeService: SceneFacadeService,
  ) {}

  onFileSelected(event: any): void {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result;
      if (!content) return;

      const objLoader = new OBJLoader();
      const scene = this.sceneCoreService.scene;

      try {
        const loadedObject = objLoader.parse(content as string);

        // Separate meshes into individual objects
        const individualObjects: THREE.Object3D[] = [];

        loadedObject.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;

            // Create a new object for each mesh
            const individualObject = new THREE.Group();
            individualObject.add(mesh.clone());

            // Set individual name
            individualObject.name = `${file.name.replace('.obj', '')}_${mesh.name || 'object'}`;

            // Apply default material if not present
            individualObject.traverse((childMesh) => {
              if ((childMesh as THREE.Mesh).isMesh) {
                const currentMesh = childMesh as THREE.Mesh;
                if (!currentMesh.material) {
                  currentMesh.material = new THREE.MeshStandardMaterial({
                    color: 0xaaaaaa, // Default gray color
                    metalness: 0.3,
                    roughness: 0.8,
                  });
                }
              }
            });

            individualObjects.push(individualObject);
          }
        });

        // Compute bounding box to center objects
        const boundingBox = new THREE.Box3();
        individualObjects.forEach((obj) => boundingBox.expandByObject(obj));
        const center = boundingBox.getCenter(new THREE.Vector3());
        const size = boundingBox.getSize(new THREE.Vector3());

        // Position logic for single vs multiple objects
        if (individualObjects.length === 1) {
          // For single object, center at origin
          individualObjects[0].position.sub(center);
          individualObjects[0].rotation.x = Math.PI / 2;
          scene.add(individualObjects[0]);
        } else {
          // For multiple objects, spread out
          const gridSize = 5; // Space between objects
          individualObjects.forEach((obj, index) => {
            const x = (index % 3) * gridSize - gridSize;
            const z = Math.floor(index / 3) * gridSize;

            // Rotate to align with XY plane
            obj.rotation.x = Math.PI / 2;

            // Position the object
            obj.position.set(x, 0, z);

            // Add to scene
            scene.add(obj);
          });
        }

        // Update grid size based on overall model size
        const maxSize = Math.max(size.x, size.y, size.z);
        this.sceneHelpersService.updateGrid(maxSize);

        // Add lights for better shading
        this.addLights(scene);

        // Add XYZ Axis markers
        this.addAxisMarkers(maxSize);

        // Trigger scene tree update
        this.sceneFacadeService.updateSceneTree();
      } catch (error) {
        console.error('Error parsing OBJ file:', error);
      }
    };
    reader.readAsText(file);
  }

  private addLights(scene: THREE.Scene): void {
    // Remove existing lights
    scene.children = scene.children.filter(
      (obj) => !(obj instanceof THREE.Light),
    );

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
    const scene = this.sceneCoreService.scene;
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
