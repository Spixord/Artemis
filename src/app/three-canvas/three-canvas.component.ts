import { Component, ElementRef, OnInit, AfterViewInit, ViewChild } from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ThreeSceneService } from '../services/three-scene.service';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
  styleUrls: ['./three-canvas.component.css']
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef;

  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private controls!: OrbitControls;

  constructor(private sceneService: ThreeSceneService) {}

  ngOnInit(): void {
    this.initScene();
  }

  ngAfterViewInit(): void {
    this.startRendering();
  }

  private initScene(): void {
    const scene = this.sceneService.getScene(); // Get the scene from the service
    scene.background = new THREE.Color(0x000000);

    // Create camera
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    this.camera.position.set(5, 5, 5);

    // Create renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.shadowMap.enabled = true;
    this.canvasContainer.nativeElement.appendChild(this.renderer.domElement);

    // Add a grid helper
    const gridHelper = new THREE.GridHelper(20, 40, 0xffffff, 0x555555);
    scene.add(gridHelper);

    // Add orbit controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.screenSpacePanning = false;
    this.controls.maxPolarAngle = Math.PI / 2;

    // Handle window resize
    window.addEventListener('resize', () => this.onWindowResize());
  }

  private startRendering(): void {
    const scene = this.sceneService.getScene(); // Get the scene from the service
    const animate = () => {
      requestAnimationFrame(animate);
      this.controls.update();
      this.renderer.render(scene, this.camera);
    };
    animate();
  }

  private onWindowResize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }
}
