// import {
//   AfterViewInit,
//   Component,
//   ElementRef,
//   EventEmitter,
//   OnInit,
//   Output,
//   ViewChild,
// } from '@angular/core';
// import * as THREE from 'three';
// import { ThreeSceneService } from '../../services/three-scene.service';
//
// @Component({
//   selector: 'app-gizmo',
//   templateUrl: './gizmo.component.html',
//   styleUrls: ['./gizmo.component.css'],
// })
// export class GizmoComponent implements OnInit, AfterViewInit {
//   @ViewChild('axisControlContainer', { static: true }) container!: ElementRef;
//
//   // Add event emitter to notify parent component of gizmo interactions
//   @Output() gizmoChanged = new EventEmitter<string>();
//
//   private scene!: THREE.Scene;
//   private camera!: THREE.PerspectiveCamera;
//   private renderer!: THREE.WebGLRenderer;
//   private raycaster = new THREE.Raycaster();
//   private mouse = new THREE.Vector2();
//   private axisObjects: { [key: string]: THREE.Mesh } = {};
//   private isMouseDown = false;
//   private selectedAxis: string | null = null;
//   private initialMousePosition = new THREE.Vector2();
//   private initialCameraPosition = new THREE.Vector3();
//   private initialCameraQuaternion = new THREE.Quaternion();
//   private textLabels: { [key: string]: THREE.Sprite } = {};
//   private fontLoader: any;
//   private isDraggingGizmo = false; // Flag to prevent feedback loops
//
//   constructor(private sceneService: ThreeSceneService) {}
//
//   ngOnInit(): void {
//     // Initialize the local scene for axis control
//     this.initAxisControlScene();
//   }
//
//   ngAfterViewInit(): void {
//     // Set up event listeners once the view is initialized
//     this.setupEventListeners();
//
//     // Wait for the main scene to be ready
//     this.sceneService.sceneReady$.subscribe((ready) => {
//       if (ready) {
//         this.startRenderingAxisControl();
//       }
//     });
//
//     // Subscribe to camera changes from main scene
//     this.sceneService.cameraChanged.subscribe(() => {
//       if (!this.isDraggingGizmo) {
//         this.updateFromMainCanvas();
//       }
//     });
//   }
//
//   private initAxisControlScene(): void {
//     // Create a separate scene for the axis control
//     this.scene = new THREE.Scene();
//
//     // Create a small renderer for the axis control widget
//     const containerElement = this.container.nativeElement;
//     const width = 100;
//     const height = 100;
//
//     this.renderer = new THREE.WebGLRenderer({
//       alpha: true,
//       antialias: true,
//     });
//     this.renderer.setSize(width, height);
//     this.renderer.setClearColor(0x000000, 0);
//     containerElement.appendChild(this.renderer.domElement);
//
//     // Create a camera specifically for the gizmo
//     const aspect = width / height;
//     this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 100);
//     this.camera.position.set(7, 7, 7);
//     this.camera.lookAt(0, 0, 0);
//     // Make sure the gizmo camera has the same up vector as main camera
//     this.camera.up.set(0, 0, 1);
//
//     // Create axis spheres
//     this.createAxisSpheres();
//   }
//
//   private createAxisSpheres(): void {
//     const sphereGeometry = new THREE.SphereGeometry(0.5, 16, 16);
//
//     // Center sphere (origin)
//     const centerMaterial = new THREE.MeshBasicMaterial({ color: 0x0088ff });
//     const centerSphere = new THREE.Mesh(sphereGeometry, centerMaterial);
//     centerSphere.position.set(0, 0, 0);
//     centerSphere.userData['axis'] = 'center';
//     this.scene.add(centerSphere);
//     this.axisObjects['center'] = centerSphere;
//
//     // Create positive axis spheres
//     this.createAxisSphere('x', 0xff3333, new THREE.Vector3(2, 0, 0), false);
//     this.createAxisSphere('y', 0x33ff33, new THREE.Vector3(0, 2, 0), false);
//     this.createAxisSphere('z', 0x3333ff, new THREE.Vector3(0, 0, 2), false);
//
//     // Create negative axis spheres
//     this.createAxisSphere('-x', 0xff3333, new THREE.Vector3(-2, 0, 0), true);
//     this.createAxisSphere('-y', 0x33ff33, new THREE.Vector3(0, -2, 0), true);
//     this.createAxisSphere('-z', 0x3333ff, new THREE.Vector3(0, 0, -2), true);
//
//     // Connect spheres with lines
//     this.createAxisLines();
//
//     // Add text labels to all spheres
//     this.createTextLabels();
//   }
//
//   private createAxisSphere(
//     axis: string,
//     color: number,
//     position: THREE.Vector3,
//     isNegative: boolean,
//   ): void {
//     const sphereGeometry = new THREE.SphereGeometry(0.5, 16, 16);
//
//     let material;
//     if (isNegative) {
//       // For negative axes, create transparent material with wireframe
//       // Use two meshes - one transparent and one wireframe
//       const transparentMaterial = new THREE.MeshBasicMaterial({
//         color: color,
//         transparent: true,
//         opacity: 0.3,
//         wireframe: false,
//       });
//
//       const wireMaterial = new THREE.MeshBasicMaterial({
//         color: color,
//         wireframe: true,
//       });
//
//       // Create the transparent sphere
//       const sphere = new THREE.Mesh(sphereGeometry, transparentMaterial);
//       sphere.position.copy(position);
//       sphere.userData['axis'] = axis;
//       this.scene.add(sphere);
//       this.axisObjects[axis] = sphere;
//
//       // Add wireframe overlay to make it more visible
//       const wireSphere = new THREE.Mesh(sphereGeometry, wireMaterial);
//       wireSphere.position.copy(position);
//       this.scene.add(wireSphere);
//     } else {
//       // For positive axes, use solid material
//       material = new THREE.MeshBasicMaterial({ color: color });
//       const sphere = new THREE.Mesh(sphereGeometry, material);
//       sphere.position.copy(position);
//       sphere.userData['axis'] = axis;
//       this.scene.add(sphere);
//       this.axisObjects[axis] = sphere;
//     }
//   }
//
//   private createTextLabels(): void {
//     const axes = ['x', 'y', 'z', '-x', '-y', '-z'];
//
//     axes.forEach((axis) => {
//       if (!this.axisObjects[axis]) return;
//
//       // Create a canvas for the text
//       const canvas = document.createElement('canvas');
//       canvas.width = 64;
//       canvas.height = 64;
//
//       const context = canvas.getContext('2d');
//       if (!context) return;
//
//       // Clear background and make it transparent
//       context.clearRect(0, 0, 64, 64);
//
//       // White text for all axes
//       context.fillStyle = 'black';
//       // Use a small font
//       context.font = 'Bold 16px Arial';
//       context.textAlign = 'center';
//       context.textBaseline = 'middle';
//
//       // Display the axis label
//       const displayText = axis.replace('-', '');
//
//       if (axis.startsWith('-')) {
//         // For negative axes, draw the axis letter and minus sign together
//         // Draw combined text (-x, -y, -z) centered on canvas
//         context.fillText('-' + displayText, 32, 32);
//       } else {
//         // For positive axes, just draw the letter centered
//         context.fillText(displayText, 32, 32);
//       }
//
//       // Use canvas as texture
//       const texture = new THREE.CanvasTexture(canvas);
//       const spriteMaterial = new THREE.SpriteMaterial({
//         map: texture,
//         transparent: true,
//         sizeAttenuation: false,
//         // Ensure the material renders in front of other objects
//         depthTest: false,
//         depthWrite: false,
//       });
//
//       const sprite = new THREE.Sprite(spriteMaterial);
//       // Make the sprite small enough
//       sprite.scale.set(0.5, 0.5, 0.5);
//
//       // Position at the center of the sphere
//       const position = this.axisObjects[axis].position.clone();
//       sprite.position.copy(position);
//
//       // Set a renderOrder to ensure it renders on top
//       sprite.renderOrder = 1;
//
//       this.scene.add(sprite);
//       this.textLabels[axis] = sprite;
//     });
//
//     // Ensure the renderer sorts objects properly
//     this.renderer.sortObjects = true;
//   }
//
//   private createAxisLines(): void {
//     // X axis line - red
//     const xLineMaterial = new THREE.LineBasicMaterial({ color: 0xff3333 });
//     const xLineGeometry = new THREE.BufferGeometry().setFromPoints([
//       new THREE.Vector3(-2, 0, 0),
//       new THREE.Vector3(2, 0, 0),
//     ]);
//     const xLine = new THREE.Line(xLineGeometry, xLineMaterial);
//     this.scene.add(xLine);
//
//     // Y axis line - green
//     const yLineMaterial = new THREE.LineBasicMaterial({ color: 0x33ff33 });
//     const yLineGeometry = new THREE.BufferGeometry().setFromPoints([
//       new THREE.Vector3(0, -2, 0),
//       new THREE.Vector3(0, 2, 0),
//     ]);
//     const yLine = new THREE.Line(yLineGeometry, yLineMaterial);
//     this.scene.add(yLine);
//
//     // Z axis line - blue
//     const zLineMaterial = new THREE.LineBasicMaterial({ color: 0x3333ff });
//     const zLineGeometry = new THREE.BufferGeometry().setFromPoints([
//       new THREE.Vector3(0, 0, -2),
//       new THREE.Vector3(0, 0, 2),
//     ]);
//     const zLine = new THREE.Line(zLineGeometry, zLineMaterial);
//     this.scene.add(zLine);
//   }
//
//   private setupEventListeners(): void {
//     const element = this.renderer.domElement;
//
//     element.addEventListener('mousedown', this.onMouseDown.bind(this));
//     element.addEventListener('mousemove', this.onMouseMove.bind(this));
//     element.addEventListener('mouseup', this.onMouseUp.bind(this));
//     element.addEventListener('mouseleave', this.onMouseLeave.bind(this));
//     element.addEventListener('dblclick', this.onDoubleClick.bind(this));
//
//     // Add a little styling for the cursor to indicate draggable
//     element.style.cursor = 'grab';
//   }
//
//   private onMouseDown(event: MouseEvent): void {
//     event.preventDefault();
//
//     const rect = this.renderer.domElement.getBoundingClientRect();
//     this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
//     this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
//
//     // Check for intersections with axis spheres
//     this.checkIntersections();
//
//     if (this.selectedAxis) {
//       this.isMouseDown = true;
//       this.isDraggingGizmo = true; // Set flag to prevent feedback loops
//
//       // Store initial positions for calculating deltas
//       this.initialMousePosition.set(this.mouse.x, this.mouse.y);
//
//       const mainCamera = this.sceneService.getCamera();
//       // Store initial camera position and rotation
//       this.initialCameraPosition.copy(mainCamera.position);
//       this.initialCameraQuaternion.copy(mainCamera.quaternion);
//
//       // Change cursor style to indicate active dragging
//       this.renderer.domElement.style.cursor = 'grabbing';
//     }
//   }
//
//   private onMouseMove(event: MouseEvent): void {
//     event.preventDefault();
//     if (!this.isMouseDown || !this.selectedAxis) return;
//
//     const rect = this.renderer.domElement.getBoundingClientRect();
//     const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
//     const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
//
//     // Calculate mouse movement delta
//     const deltaX = x - this.initialMousePosition.x;
//     const deltaY = y - this.initialMousePosition.y;
//
//     // Apply rotation based on selected axis
//     this.rotateCamera(deltaX, deltaY);
//
//     // Emit event to notify ThreeCanvasComponent that the gizmo has changed
//     this.gizmoChanged.emit(this.selectedAxis);
//   }
//
//   private onMouseUp(event: MouseEvent): void {
//     event.preventDefault();
//     this.isMouseDown = false;
//     this.selectedAxis = null;
//     this.isDraggingGizmo = false; // Reset flag
//     this.renderer.domElement.style.cursor = 'grab';
//   }
//
//   private onMouseLeave(event: MouseEvent): void {
//     event.preventDefault();
//     this.isMouseDown = false;
//     this.selectedAxis = null;
//     this.isDraggingGizmo = false; // Reset flag
//     this.renderer.domElement.style.cursor = 'grab';
//   }
//
//   private onDoubleClick(event: MouseEvent): void {
//     event.preventDefault();
//
//     const rect = this.renderer.domElement.getBoundingClientRect();
//     this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
//     this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
//
//     // Check for intersections with axis spheres
//     this.raycaster.setFromCamera(this.mouse, this.camera);
//     const intersects = this.raycaster.intersectObjects(
//       Object.values(this.axisObjects),
//     );
//
//     if (intersects.length > 0) {
//       const intersected = intersects[0].object;
//       const axis = intersected.userData['axis'];
//
//       // Align camera with the double-clicked axis
//       if (axis !== 'center') {
//         this.isDraggingGizmo = true; // Set flag to prevent feedback loops
//         this.alignCameraWithAxis(axis);
//         this.gizmoChanged.emit(axis);
//         setTimeout(() => {
//           this.isDraggingGizmo = false;
//         }, 100); // Reset flag after a short delay
//       }
//     }
//   }
//
//   private checkIntersections(): void {
//     // Update the picking ray with the camera and mouse position
//     this.raycaster.setFromCamera(this.mouse, this.camera);
//
//     // Calculate objects intersecting the picking ray
//     const intersects = this.raycaster.intersectObjects(
//       Object.values(this.axisObjects),
//     );
//
//     if (intersects.length > 0) {
//       const intersected = intersects[0].object;
//       this.selectedAxis = intersected.userData['axis'];
//     } else {
//       this.selectedAxis = null;
//     }
//   }
//
//   public alignCameraWithAxis(axis: string): void {
//     if (!axis) return;
//
//     const mainCamera = this.sceneService.getCamera();
//     const controls = this.sceneService.getControls();
//     const distance = mainCamera.position.length();
//
//     // Define new camera positions based on axis
//     // Important: Match coordinate system with main scene (Z is up)
//     switch (axis) {
//       case 'x':
//         // View along X axis
//         mainCamera.position.set(distance, 0, 0);
//         mainCamera.up.set(0, 0, 1); // Z is up
//         break;
//       case '-x':
//         // View along -X axis
//         mainCamera.position.set(-distance, 0, 0);
//         mainCamera.up.set(0, 0, 1); // Z is up
//         break;
//       case 'y':
//         // View along Y axis
//         mainCamera.position.set(0, distance, 0);
//         mainCamera.up.set(0, 0, 1); // Z is up
//         break;
//       case '-y':
//         // View along -Y axis
//         mainCamera.position.set(0, -distance, 0);
//         mainCamera.up.set(0, 0, 1); // Z is up
//         break;
//       case 'z':
//         // View along Z axis (looking down)
//         mainCamera.position.set(0, 0, distance);
//         mainCamera.up.set(0, 1, 0); // Y is up when looking along Z
//         break;
//       case '-z':
//         // View along -Z axis (looking up)
//         mainCamera.position.set(0, 0, -distance);
//         mainCamera.up.set(0, 1, 0); // Y is up when looking along -Z
//         break;
//     }
//
//     // Look at center
//     mainCamera.lookAt(0, 0, 0);
//     controls.update();
//
//     // Manually trigger the camera changed event after we modify the camera
//     // But set a flag to avoid feedback loop
//     this.sceneService.triggerCameraChanged();
//   }
//
//   private rotateCamera(deltaX: number, deltaY: number): void {
//     if (!this.selectedAxis) return;
//
//     const mainCamera = this.sceneService.getCamera();
//     const controls = this.sceneService.getControls();
//     const rotationSpeed = 2.0;
//
//     // Create rotation vectors aligned with scene axes
//     const xAxis = new THREE.Vector3(1, 0, 0);
//     const yAxis = new THREE.Vector3(0, 1, 0);
//     const zAxis = new THREE.Vector3(0, 0, 1);
//
//     switch (this.selectedAxis) {
//       case 'x':
//       case '-x':
//         // Rotate around X axis when dragging X sphere
//         mainCamera.position.applyAxisAngle(xAxis, -deltaY * rotationSpeed);
//         break;
//       case 'y':
//       case '-y':
//         // Rotate around Y axis when dragging Y sphere
//         mainCamera.position.applyAxisAngle(yAxis, -deltaX * rotationSpeed);
//         break;
//       case 'z':
//       case '-z':
//         // Rotate around Z axis when dragging Z sphere
//         mainCamera.position.applyAxisAngle(zAxis, -deltaX * rotationSpeed);
//         break;
//       case 'center':
//         // For center sphere, rotate in the camera's local space
//         const right = new THREE.Vector3(1, 0, 0).applyQuaternion(
//           mainCamera.quaternion,
//         );
//         const up = new THREE.Vector3(0, 1, 0).applyQuaternion(
//           mainCamera.quaternion,
//         );
//
//         mainCamera.position.applyAxisAngle(right, deltaY * rotationSpeed);
//         mainCamera.position.applyAxisAngle(up, -deltaX * rotationSpeed);
//         break;
//     }
//
//     mainCamera.lookAt(0, 0, 0);
//     controls.update();
//
//     // Manually trigger the camera changed event after we modify the camera
//     this.sceneService.triggerCameraChanged();
//   }
//
//   private startRenderingAxisControl(): void {
//     const animate = () => {
//       requestAnimationFrame(animate);
//
//       const mainCamera = this.sceneService.getCamera();
//       if (mainCamera && !this.isDraggingGizmo) {
//         // Sync the axis control camera view direction with the main camera
//         // but keep it at a fixed distance from the origin
//         const direction = mainCamera.position.clone().normalize();
//         this.camera.position.copy(direction.multiplyScalar(7));
//         this.camera.up.copy(mainCamera.up); // Use the same up vector
//         this.camera.lookAt(0, 0, 0);
//
//         // Update sprite orientations to always face the camera
//         Object.values(this.textLabels).forEach((sprite) => {
//           // Make sprites always face the camera
//           sprite.lookAt(this.camera.position);
//         });
//       }
//
//       this.renderer.render(this.scene, this.camera);
//     };
//
//     animate();
//   }
//
//   // Method to be called when main THREE.js canvas changes
//   public updateFromMainCanvas(): void {
//     // This is called from the main canvas when it is transformed
//     const mainCamera = this.sceneService.getCamera();
//     if (mainCamera && !this.isDraggingGizmo) {
//       // Update gizmo representation to match main canvas
//       this.camera.up.copy(mainCamera.up);
//       // Force a render to update the gizmo view
//       this.renderer.render(this.scene, this.camera);
//     }
//   }
// }
