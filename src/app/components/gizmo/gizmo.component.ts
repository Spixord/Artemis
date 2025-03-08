import {
  AfterViewInit,
  Component,
  ElementRef,
  OnInit,
  ViewChild,
} from '@angular/core';
import * as THREE from 'three';
import { ThreeSceneService } from '../../services/three-scene.service';

@Component({
  selector: 'app-gizmo',
  templateUrl: './gizmo.component.html',
  styleUrls: ['./gizmo.component.css'],
})
export class GizmoComponent implements OnInit, AfterViewInit {
  @ViewChild('axisControlContainer', { static: true }) container!: ElementRef;

  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private axisObjects: { [key: string]: THREE.Mesh } = {};
  private isMouseDown = false;
  private selectedAxis: any;
  private initialCameraPosition = new THREE.Vector3();
  private initialCameraQuaternion = new THREE.Quaternion();

  constructor(private sceneService: ThreeSceneService) {}

  ngOnInit(): void {
    // Initialize the local scene for axis control
    this.initAxisControlScene();
  }

  ngAfterViewInit(): void {
    // Set up event listeners once the view is initialized
    this.setupEventListeners();

    // Wait for the main scene to be ready
    this.sceneService.sceneReady$.subscribe((ready) => {
      if (ready) {
        this.startRenderingAxisControl();
      }
    });
  }

  private initAxisControlScene(): void {
    // Create a separate scene for the axis control
    this.scene = new THREE.Scene();

    // Create a small renderer for the axis control widget
    const containerElement = this.container.nativeElement;
    const width = 100;
    const height = 100;

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
    });
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0x000000, 0);
    containerElement.appendChild(this.renderer.domElement);

    // Create a camera specifically for the gizmo
    const aspect = width / height;
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 100);
    this.camera.position.set(7, 7, 7);
    this.camera.lookAt(0, 0, 0);
    // Make sure the gizmo camera has the same up vector as main camera
    this.camera.up.set(0, 0, 1);

    // Create axis spheres
    this.createAxisSpheres();
  }

  private createAxisSpheres(): void {
    const sphereGeometry = new THREE.SphereGeometry(0.5, 16, 16);

    // Center sphere (origin)
    const centerMaterial = new THREE.MeshBasicMaterial({ color: 0x0088ff });
    const centerSphere = new THREE.Mesh(sphereGeometry, centerMaterial);
    centerSphere.position.set(0, 0, 0);
    centerSphere.userData['axis'] = 'center';
    this.scene.add(centerSphere);
    this.axisObjects['center'] = centerSphere;

    // X axis - red (matching main scene)
    const xMaterial = new THREE.MeshBasicMaterial({ color: 0xff3333 });
    const xSphere = new THREE.Mesh(sphereGeometry, xMaterial);
    xSphere.position.set(2, 0, 0);
    xSphere.userData['axis'] = 'x';
    this.scene.add(xSphere);
    this.axisObjects['x'] = xSphere;

    // Y axis - green (matching main scene)
    const yMaterial = new THREE.MeshBasicMaterial({ color: 0x33ff33 });
    const ySphere = new THREE.Mesh(sphereGeometry, yMaterial);
    ySphere.position.set(0, 2, 0);
    ySphere.userData['axis'] = 'y';
    this.scene.add(ySphere);
    this.axisObjects['y'] = ySphere;

    // Z axis - blue (matching main scene - this is UP in your main scene)
    const zMaterial = new THREE.MeshBasicMaterial({ color: 0x3333ff });
    const zSphere = new THREE.Mesh(sphereGeometry, zMaterial);
    zSphere.position.set(0, 0, 2);
    zSphere.userData['axis'] = 'z';
    this.scene.add(zSphere);
    this.axisObjects['z'] = zSphere;

    // Connect spheres with lines
    this.createAxisLines();
  }

  private createAxisLines(): void {
    // X axis line - red
    const xLineMaterial = new THREE.LineBasicMaterial({ color: 0xff3333 });
    const xLineGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(2, 0, 0),
    ]);
    const xLine = new THREE.Line(xLineGeometry, xLineMaterial);
    this.scene.add(xLine);

    // Y axis line - green
    const yLineMaterial = new THREE.LineBasicMaterial({ color: 0x33ff33 });
    const yLineGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 2, 0),
    ]);
    const yLine = new THREE.Line(yLineGeometry, yLineMaterial);
    this.scene.add(yLine);

    // Z axis line - blue
    const zLineMaterial = new THREE.LineBasicMaterial({ color: 0x3333ff });
    const zLineGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 2),
    ]);
    const zLine = new THREE.Line(zLineGeometry, zLineMaterial);
    this.scene.add(zLine);
  }

  private setupEventListeners(): void {
    const element = this.renderer.domElement;

    element.addEventListener('mousedown', this.onMouseDown.bind(this));
    element.addEventListener('mousemove', this.onMouseMove.bind(this));
    element.addEventListener('mouseup', this.onMouseUp.bind(this));
    element.addEventListener('mouseleave', this.onMouseLeave.bind(this));
  }

  private onMouseDown(event: MouseEvent): void {
    event.preventDefault();
    this.isMouseDown = true;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    // Check for intersections with axis spheres
    this.checkIntersections();

    if (this.selectedAxis) {
      const mainCamera = this.sceneService.getCamera();
      // Store initial camera position and rotation
      this.initialCameraPosition.copy(mainCamera.position);
      this.initialCameraQuaternion.copy(mainCamera.quaternion);
    }
  }

  private onMouseMove(event: MouseEvent): void {
    event.preventDefault();
    if (!this.isMouseDown || !this.selectedAxis) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    // Calculate mouse movement delta
    const deltaX = x - this.mouse.x;
    const deltaY = y - this.mouse.y;

    // Apply rotation based on selected axis
    this.rotateCamera(deltaX, deltaY);

    // Update mouse position
    this.mouse.x = x;
    this.mouse.y = y;
  }

  private onMouseUp(event: MouseEvent): void {
    event.preventDefault();
    this.isMouseDown = false;
    this.selectedAxis = null;
  }

  private onMouseLeave(event: MouseEvent): void {
    event.preventDefault();
    this.isMouseDown = false;
    this.selectedAxis = null;
  }

  private checkIntersections(): void {
    // Update the picking ray with the camera and mouse position
    this.raycaster.setFromCamera(this.mouse, this.camera);

    // Calculate objects intersecting the picking ray
    const intersects = this.raycaster.intersectObjects(
      Object.values(this.axisObjects),
    );

    if (intersects.length > 0) {
      const intersected = intersects[0].object;
      this.selectedAxis = intersected.userData['axis'];

      // Handle direct axis view changes on click
      if (this.selectedAxis !== 'center') {
        this.alignCameraWithAxis(this.selectedAxis);
      }
    } else {
      this.selectedAxis = null;
    }
  }

  private alignCameraWithAxis(axis: string): void {
    if (!axis) return;

    const mainCamera = this.sceneService.getCamera();
    const controls = this.sceneService.getControls();
    const distance = mainCamera.position.length();

    // Define new camera positions based on axis
    // Important: Match coordinate system with main scene (Z is up)
    switch (axis) {
      case 'x':
        // View along X axis
        mainCamera.position.set(distance, 0, 0);
        mainCamera.up.set(0, 0, 1); // Z is up
        break;
      case 'y':
        // View along Y axis
        mainCamera.position.set(0, distance, 0);
        mainCamera.up.set(0, 0, 1); // Z is up
        break;
      case 'z':
        // View along Z axis (looking down)
        mainCamera.position.set(0, 0, distance);
        mainCamera.up.set(0, 1, 0); // Y is up when looking along Z
        break;
    }

    // Look at center
    mainCamera.lookAt(0, 0, 0);
    controls.update();
  }

  private rotateCamera(deltaX: number, deltaY: number): void {
    if (!this.selectedAxis || this.selectedAxis === 'center') return;

    const mainCamera = this.sceneService.getCamera();
    const controls = this.sceneService.getControls();
    const rotationSpeed = 2.0;

    // Create rotation vectors aligned with scene axes
    const xAxis = new THREE.Vector3(1, 0, 0);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const zAxis = new THREE.Vector3(0, 0, 1);

    switch (this.selectedAxis) {
      case 'x':
        // Rotate around X axis
        mainCamera.position.applyAxisAngle(xAxis, -deltaY * rotationSpeed);
        break;
      case 'y':
        // Rotate around Y axis
        mainCamera.position.applyAxisAngle(yAxis, -deltaX * rotationSpeed);
        break;
      case 'z':
        // Rotate around Z axis
        mainCamera.position.applyAxisAngle(zAxis, -deltaX * rotationSpeed);
        break;
    }

    mainCamera.lookAt(0, 0, 0);
    controls.update();
  }

  private startRenderingAxisControl(): void {
    const animate = () => {
      requestAnimationFrame(animate);

      const mainCamera = this.sceneService.getCamera();
      if (mainCamera) {
        // Sync the axis control camera view direction with the main camera
        // but keep it at a fixed distance from the origin
        const direction = mainCamera.position.clone().normalize();
        this.camera.position.copy(direction.multiplyScalar(7));
        this.camera.up.copy(mainCamera.up); // Use the same up vector
        this.camera.lookAt(0, 0, 0);
      }

      this.renderer.render(this.scene, this.camera);
    };

    animate();
  }
}
