import { Component } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { ThreeSceneService } from '../../services/three-scene.service';

@Component({
  selector: 'app-obj-uploader',
  templateUrl: './obj-uploader.component.html',
  styleUrls: ['./obj-uploader.component.css']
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
      const scene = this.sceneService.getScene(); // Get the shared scene
      const object = objLoader.parse(content as string);

      object.position.set(0, 0, 0);
      scene.add(object);
    };
    reader.readAsText(file);
  }
}
