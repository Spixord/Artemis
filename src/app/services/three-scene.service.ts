// import { EventEmitter, Injectable } from '@angular/core';
// import * as THREE from 'three';
// import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
// import { BehaviorSubject } from 'rxjs';
// import { ViewportGizmo } from 'three-viewport-gizmo';
// import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
//
// @Injectable({
//   providedIn: 'root',
// })
// export class ThreeSceneService {
//   private _scene: THREE.Scene;
//   private _camera!: THREE.PerspectiveCamera;
//   private _renderer!: THREE.WebGLRenderer;
//   private _controls!: OrbitControls;
//   private _gridHelper!: THREE.GridHelper;
//   private _axesHelper!: THREE.Group;
//   private _gizmo!: ViewportGizmo;
//   private transformControls!: TransformControls;
//
//   // Scene readiness tracker
//   private sceneReady = new BehaviorSubject<boolean>(false);
//   public sceneReady$ = this.sceneReady.asObservable(); // Observable for components
//
//   // Selection properties
//   private raycaster = new THREE.Raycaster();
//   private mouse = new THREE.Vector2();
//   private selectedObject: THREE.Object3D | null = null;
//   private originalMaterials = new Map(); // Store original materials
//
//   // Event emitter for object selection
//   public objectSelected = new EventEmitter<THREE.Object3D | null>();
//
//   // Event emitter for camera movements to notify the gizmo
//   public cameraChanged = new EventEmitter<void>();
//
//   constructor() {
//     this._scene = new THREE.Scene();
//   }
//
//   /** Public getters for essential scene objects */
//   public get scene(): THREE.Scene {
//     return this._scene;
//   }
//
//   public get camera(): THREE.PerspectiveCamera {
//     return this._camera;
//   }
//
//   public get renderer(): THREE.WebGLRenderer {
//     return this._renderer;
//   }
//
//   public get controls(): OrbitControls {
//     return this._controls;
//   }
//
//   /** Initializes the scene, camera, and renderer */
//   public initScene(container: HTMLElement): void {
//     const width = container.clientWidth;
//     const height = container.clientHeight;
//
//     // Create camera
//     this._camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
//     this._camera.position.set(10, 10, 5);
//     this._camera.lookAt(0, 0, 10);
//     this._camera.up.set(0, 0, 1);
//
//     // Create renderer
//     this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
//     this._renderer.setSize(width, height);
//     this._renderer.setPixelRatio(window.devicePixelRatio);
//     this._renderer.shadowMap.enabled = true;
//     container.appendChild(this._renderer.domElement);
//
//     // Add orbit controls
//     this._controls = new OrbitControls(this._camera, this._renderer.domElement);
//     this._controls.enableDamping = true;
//     this._controls.dampingFactor = 0.1;
//     this._controls.screenSpacePanning = false;
//     this._controls.maxPolarAngle = Math.PI;
//
//     // Notify on camera changes
//     this._controls.addEventListener('change', () => {
//       this.cameraChanged.emit();
//       this.render(); // Add this to match HTML example - render on controls change
//     });
//
//     // Setup viewport gizmo
//     this._gizmo = new ViewportGizmo(this._camera, this._renderer, {
//       className: 'responsive-gizmo',
//     });
//     this._gizmo.attachControls(this._controls);
//
//     // Handle window resize
//     window.addEventListener('resize', () => this.onWindowResize());
//
//     // Add click listener for object selection
//     this._renderer.domElement.addEventListener('click', (event) =>
//       this.onMouseClick(event),
//     );
//
//     // Initialize grid and axis helpers
//     this.updateGrid(10);
//
//     // Initialize transform controls
//     this.transformControls = new TransformControls(
//       this._camera,
//       this._renderer.domElement,
//     );
//
//     this.transformControls.addEventListener('change', () => {
//       this.render(); // Add direct render call here like in HTML example
//     });
//
//     this.transformControls.addEventListener('dragging-changed', (event) => {
//       this._controls.enabled = !event.value;
//     });
//
//     // Start rendering loop
//     this.startRendering();
//
//     // Notify components that the scene is ready
//     this.sceneReady.next(true);
//   }
//
//   /** Update transform controls to attach to selected object */
//   private updateTransformControls(): void {
//     if (this.selectedObject) {
//       // Attach the transform controls to the selected object
//       this.transformControls.attach(this.selectedObject);
//
//       // Add the helper to the scene if not already added
//       const helper = this.transformControls.getHelper();
//       if (!this._scene.children.includes(helper)) {
//         this._scene.add(helper);
//       }
//     } else {
//       this.transformControls.detach();
//
//       // Optionally remove the helper from the scene when not in use
//       const helper = this.transformControls.getHelper();
//       this._scene.remove(helper);
//     }
//
//     this.render(); // Render after changes
//   }
//
//   /** Handle mouse click for object selection */
//   private onMouseClick(event: MouseEvent): void {
//     const rect = this._renderer.domElement.getBoundingClientRect();
//     this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
//     this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
//     this.raycaster.setFromCamera(this.mouse, this._camera);
//
//     const intersects = this.raycaster.intersectObjects(
//       this._scene.children,
//       true,
//     );
//     this.clearSelection();
//
//     if (intersects.length > 0) {
//       const selectedObject = intersects.find((obj) => {
//         return (
//           obj.object.type === 'Mesh' &&
//           obj.object.parent?.name !== 'gridHelper' &&
//           obj.object.parent?.name !== 'axesHelper'
//         );
//       });
//
//       if (selectedObject) {
//         let topObject = selectedObject.object;
//         while (topObject.parent && topObject.parent !== this._scene) {
//           topObject = topObject.parent;
//         }
//         this.selectObject(topObject);
//       }
//     }
//     this.objectSelected.emit(this.selectedObject);
//   }
//
//   /** Select an object and highlight it */
//   private selectObject(object: THREE.Object3D): void {
//     this.selectedObject = object;
//
//     // Instead of using OutlinePass, we'll use a simple color change for selected objects
//     object.traverse((child) => {
//       if (child instanceof THREE.Mesh && child.material) {
//         // Store original material if not already stored
//         if (!this.originalMaterials.has(child.uuid)) {
//           this.originalMaterials.set(child.uuid, child.material);
//
//           // Create a highlighted material
//           if (Array.isArray(child.material)) {
//             // Handle multi-material objects
//             child.material = child.material.map((mat) =>
//               mat
//                 .clone()
//                 .setValues({
//                   emissive: new THREE.Color(0x8a2be2),
//                   emissiveIntensity: 0.5,
//                 }),
//             );
//           } else {
//             // Single material
//             child.material = child.material.clone();
//             child.material.emissive = new THREE.Color(0x8a2be2);
//             child.material.emissiveIntensity = 0.5;
//           }
//         }
//       }
//     });
//
//     this.updateTransformControls();
//     this.render(); // Render after selection
//   }
//
//   /** Clear the current selection */
//   public clearSelection(): void {
//     if (this.selectedObject) {
//       // Restore original materials
//       this.selectedObject.traverse((child) => {
//         if (
//           child instanceof THREE.Mesh &&
//           this.originalMaterials.has(child.uuid)
//         ) {
//           child.material = this.originalMaterials.get(child.uuid);
//           this.originalMaterials.delete(child.uuid);
//         }
//       });
//     }
//
//     this.selectedObject = null;
//     this.updateTransformControls();
//     this.render(); // Render after clearing selection
//   }
//
//   /** Get the currently selected object */
//   public getSelectedObject(): THREE.Object3D | null {
//     return this.selectedObject;
//   }
//
//   /** Updates the grid and axes based on model size */
//   public updateGrid(modelSize: number): void {
//     if (!this._scene) return;
//
//     const oldGrid = this._scene.getObjectByName('gridHelper');
//     if (oldGrid) this._scene.remove(oldGrid);
//     const oldAxes = this._scene.getObjectByName('axesHelper');
//     if (oldAxes) this._scene.remove(oldAxes);
//
//     const gridSize = Math.max(100, modelSize * 2);
//     const divisions = Math.max(50, gridSize / 10);
//
//     this._gridHelper = new THREE.GridHelper(
//       gridSize,
//       divisions,
//       0xffffff,
//       0xa9a9a9,
//     );
//     this._gridHelper.name = 'gridHelper';
//     this._gridHelper.rotation.x = Math.PI / 2;
//     this._scene.add(this._gridHelper);
//
//     this._axesHelper = new THREE.Group();
//     this._axesHelper.name = 'axesHelper';
//
//     const xAxisMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
//     const xAxisGeometry = new THREE.BufferGeometry().setFromPoints([
//       new THREE.Vector3(-gridSize / 2, 0, 0),
//       new THREE.Vector3(gridSize / 2, 0, 0),
//     ]);
//     const xAxis = new THREE.Line(xAxisGeometry, xAxisMaterial);
//     this._axesHelper.add(xAxis);
//
//     const yAxisMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
//     const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
//       new THREE.Vector3(0, -gridSize / 2, 0),
//       new THREE.Vector3(0, gridSize / 2, 0),
//     ]);
//     const yAxis = new THREE.Line(yAxisGeometry, yAxisMaterial);
//     this._axesHelper.add(yAxis);
//
//     this._scene.add(this._axesHelper);
//
//     this.render(); // Render after grid update
//   }
//
//   /** Handles window resize events */
//   private onWindowResize(): void {
//     const container = this._renderer.domElement.parentElement;
//     if (!container) return;
//
//     const width = container.clientWidth;
//     const height = container.clientHeight;
//     this._camera.aspect = width / height;
//     this._camera.updateProjectionMatrix();
//     this._renderer.setSize(width, height);
//
//     this._gizmo.update();
//     this.render(); // Render after resize
//   }
//
//   /** Direct render method matching HTML example */
//   public render(): void {
//     if (this._renderer && this._scene && this._camera) {
//       this._renderer.render(this._scene, this._camera);
//       this._gizmo.render();
//     }
//   }
//
//   /** Starts the animation loop */
//   private startRendering(): void {
//     const animate = () => {
//       requestAnimationFrame(animate);
//       this._controls.update(); // Update controls
//       this.render(); // Simple direct render call like in the HTML example
//     };
//     animate();
//   }
// }
