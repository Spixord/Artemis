import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BehaviorSubject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class ThreeSceneService {
  private scene: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private controls!: OrbitControls;
  private gridHelper!: THREE.GridHelper;
  private axesHelper!: THREE.Group;
  // Scene readiness tracker
  private sceneReady = new BehaviorSubject<boolean>(false);
  public sceneReady$ = this.sceneReady.asObservable(); // Observable for components

  constructor() {
    this.scene = new THREE.Scene();
  }

  /** Initializes the scene, camera, and renderer */
  public initScene(container: HTMLElement): void {
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Create camera
    this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    this.camera.position.set(10, 10, 5);
    this.camera.lookAt(0, 0, 10);
    this.camera.up.set(0, 0, 1);

    // Create renderer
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
    this.controls.maxPolarAngle = Math.PI;

    // Handle window resize
    window.addEventListener('resize', () => this.onWindowResize());

    // Initialize grid and axis helpers
    this.updateGrid(10);

    // Start rendering loop
    this.startRendering();

    // Notify components that the scene is ready
    this.sceneReady.next(true);
  }

  /** Returns the scene */
  public getScene(): THREE.Scene {
    return this.scene;
  }

  /** Returns the camera */
  public getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  /** Returns the renderer */
  public getRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }

  /** Returns the controls */
  public getControls(): OrbitControls {
    return this.controls;
  }

  /** Updates the grid and axes */
  public updateGrid(modelSize: number): void {
    if (!this.scene) return;

    // Remove existing grid and axes
    const oldGrid = this.scene.getObjectByName('gridHelper');
    if (oldGrid) this.scene.remove(oldGrid);

    const oldAxes = this.scene.getObjectByName('axesHelper');
    if (oldAxes) this.scene.remove(oldAxes);

    // Adjust grid size dynamically
    const gridSize = Math.max(100, modelSize * 2);
    const divisions = Math.max(50, gridSize / 10);

    // Create GridHelper
    this.gridHelper = new THREE.GridHelper(
      gridSize,
      divisions,
      0xffffff,
      0x555555,
    );
    this.gridHelper.name = 'gridHelper';
    this.gridHelper.rotation.x = Math.PI / 2;
    this.scene.add(this.gridHelper);

    // Create custom AxesHelper
    this.axesHelper = new THREE.Group();
    this.axesHelper.name = 'axesHelper';

    const xAxisMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
    const xAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-gridSize / 2, 0, 0),
      new THREE.Vector3(gridSize / 2, 0, 0),
    ]);
    const xAxis = new THREE.Line(xAxisGeometry, xAxisMaterial);
    this.axesHelper.add(xAxis);

    const yAxisMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -gridSize / 2, 0),
      new THREE.Vector3(0, gridSize / 2, 0),
    ]);
    const yAxis = new THREE.Line(yAxisGeometry, yAxisMaterial);
    this.axesHelper.add(yAxis);

    this.scene.add(this.axesHelper);
  }

  /** Handles window resize */
  private onWindowResize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  /** Starts the rendering loop */
  private startRendering(): void {
    const animate = () => {
      requestAnimationFrame(animate);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }
}
