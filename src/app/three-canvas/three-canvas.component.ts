import {
  Component,
  ElementRef,
  OnInit,
  AfterViewInit,
  ViewChild,
} from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ThreeSceneService } from '../services/three-scene.service';

@Component({
  selector: 'app-three-canvas',
  templateUrl: './three-canvas.component.html',
  styleUrls: ['./three-canvas.component.css'],
})
export class ThreeCanvasComponent implements OnInit, AfterViewInit {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef;

  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private controls!: OrbitControls;
  private gridHelper!: THREE.GridHelper;
  private axesHelper!: THREE.Group;

  constructor(private sceneService: ThreeSceneService) {}

  ngOnInit(): void {
    this.initScene();
  }

  ngAfterViewInit(): void {
    this.startRendering();
  }

  private initScene(): void {
    const scene = this.sceneService.getScene();
    const container = this.canvasContainer.nativeElement;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Create camera - Positioned at (+X, +Y, slightly above) looking at +Z
    this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    this.camera.position.set(10, 10, 5); // +X, +Y, slightly upward on Z
    this.camera.lookAt(0, 0, 10); // Look at +Z
    this.camera.up.set(0, 0, 1); // Ensure Z is up

    // Create a transparent WebGL renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.shadowMap.enabled = true;
    container.appendChild(this.renderer.domElement);

    // Add orbit controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.screenSpacePanning = false;
    this.controls.maxPolarAngle = Math.PI; // Allow full rotation on XY plane

    // Handle window resize
    window.addEventListener('resize', () => this.onWindowResize());

    // Initialize grid and axis helpers
    this.updateGrid(scene, 10);
  }

  private startRendering(): void {
    const scene = this.sceneService.getScene();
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

  public updateGrid(scene: THREE.Scene, modelSize: number): void {
    // Remove existing grid and axes if they exist
    const oldGrid = scene.getObjectByName('gridHelper');
    if (oldGrid) scene.remove(oldGrid);

    const oldAxes = scene.getObjectByName('axesHelper');
    if (oldAxes) scene.remove(oldAxes);

    // Adjust grid size dynamically
    const gridSize = Math.max(100, modelSize * 2);
    const divisions = Math.max(50, gridSize / 10);

    // Create GridHelper (XY Plane)
    this.gridHelper = new THREE.GridHelper(
      gridSize,
      divisions,
      0xffffff,
      0x555555,
    );
    this.gridHelper.name = 'gridHelper';
    this.gridHelper.rotation.x = Math.PI / 2; // Rotate to XY plane
    scene.add(this.gridHelper);

    // Create custom AxesHelper
    this.axesHelper = new THREE.Group();
    this.axesHelper.name = 'axesHelper';

    // X-Axis (Red) - Extends left/right (horizontal)
    const xAxisMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
    const xAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-gridSize / 2, 0, 0),
      new THREE.Vector3(gridSize / 2, 0, 0),
    ]);
    const xAxis = new THREE.Line(xAxisGeometry, xAxisMaterial);
    this.axesHelper.add(xAxis);

    // Y-Axis (Green) - Extends up/down (vertical)
    const yAxisMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -gridSize / 2, 0),
      new THREE.Vector3(0, gridSize / 2, 0),
    ]);
    const yAxis = new THREE.Line(yAxisGeometry, yAxisMaterial);
    this.axesHelper.add(yAxis);

    scene.add(this.axesHelper);
  }
}
