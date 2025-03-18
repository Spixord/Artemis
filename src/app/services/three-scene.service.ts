import { EventEmitter, Injectable } from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BehaviorSubject } from 'rxjs';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { ViewportGizmo } from 'three-viewport-gizmo';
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
  private gizmo!: ViewportGizmo;

  // Post-processing
  private composer!: EffectComposer;
  private outlinePass!: OutlinePass;

  // Scene readiness tracker
  private sceneReady = new BehaviorSubject<boolean>(false);
  public sceneReady$ = this.sceneReady.asObservable(); // Observable for components

  // Event emitter for camera movements to notify the gizmo
  public cameraChanged = new EventEmitter<void>();

  // Selection properties
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectedObject: THREE.Object3D | null = null;



  // Event emitter for object selection
  public objectSelected = new EventEmitter<THREE.Object3D | null>();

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

    // Setup post-processing
    this.setupPostProcessing(width, height);

    // Add orbit controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.screenSpacePanning = false;
    this.controls.maxPolarAngle = Math.PI;

    // Add event listener to controls to notify when camera moves
    this.controls.addEventListener('change', () => {
      this.cameraChanged.emit();
    });
    this.gizmo = new ViewportGizmo(this.camera, this.renderer, {
  className: "responsive-gizmo",
});
    this.gizmo.attachControls(this.controls);
    // Handle window resize
    window.addEventListener('resize', () => this.onWindowResize());

    // Add click listener for object selection
    this.renderer.domElement.addEventListener('click', (event) => this.onMouseClick(event));

    // Initialize grid and axis helpers
    this.updateGrid(10);

    // Start rendering loop
    this.startRendering();

    // Notify components that the scene is ready
    this.sceneReady.next(true);
  }

  private setupPostProcessing(width: number, height: number): void {
    // Create effect composer
    this.composer = new EffectComposer(this.renderer);

    // Add render pass
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    // Add outline pass
    this.outlinePass = new OutlinePass(
      new THREE.Vector2(width, height),
      this.scene,
      this.camera
    );

    // Configure outline pass
    this.outlinePass.edgeStrength = 3.0;
    this.outlinePass.edgeGlow = 0.0;
    this.outlinePass.edgeThickness = 1.0;
    this.outlinePass.pulsePeriod = 0;
    this.outlinePass.visibleEdgeColor.set(new THREE.Color(0x8A2BE2)); // Purple color (BlueViolet)
    this.outlinePass.hiddenEdgeColor.set(new THREE.Color(0x190280));

    this.composer.addPass(this.outlinePass);

    // Add FXAA shader pass for anti-aliasing
    const fxaaPass = new ShaderPass(FXAAShader);
    fxaaPass.uniforms['resolution'].value.set(1 / width, 1 / height);
    fxaaPass.renderToScreen = true;
    this.composer.addPass(fxaaPass);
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

  /** Manually trigger camera changed event */
  public triggerCameraChanged(): void {
    this.cameraChanged.emit();
  }

  /** Handle mouse click for object selection */
  private onMouseClick(event: MouseEvent): void {
    // Calculate mouse position in normalized device coordinates
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    // Update the picking ray with the camera and mouse position
    this.raycaster.setFromCamera(this.mouse, this.camera);

    // Calculate objects intersecting the picking ray
    const intersects = this.raycaster.intersectObjects(this.scene.children, true);

    // Clear previous selection
    this.clearSelection();

    // Select new object if there's an intersection
    if (intersects.length > 0) {
      // Find the first intersected mesh (not grid or axes)
      const selectedObject = intersects.find(obj => {
        // Skip grid and axes helper objects
        return obj.object.type === 'Mesh' &&
               obj.object.parent?.name !== 'gridHelper' &&
               obj.object.parent?.name !== 'axesHelper';
      });

      if (selectedObject) {
        // Find the topmost parent object that's not the scene
        let topObject = selectedObject.object;
        while (topObject.parent && topObject.parent !== this.scene) {
          topObject = topObject.parent;
        }

        this.selectObject(topObject);
      }
    }

    // Emit selection event
    this.objectSelected.emit(this.selectedObject);
  }

  /** Select an object and create an outline for it */
  private selectObject(object: THREE.Object3D): void {
    this.selectedObject = object;

    // Set selected objects for the outline pass
    if (this.outlinePass) {
      this.outlinePass.selectedObjects = [object];
    }

  }





  /** Clear current selection */
  public clearSelection(): void {
    this.selectedObject = null;

    // Clear selected objects from the outline pass
    if (this.outlinePass) {
      this.outlinePass.selectedObjects = [];
    }
  }

  /** Get currently selected object */
  public getSelectedObject(): THREE.Object3D | null {
    return this.selectedObject;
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
      0xA9A9A9,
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
    const container = this.renderer.domElement.parentElement;
    if (!container) return;

    const width = container.clientWidth;
    const height = container.clientHeight;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);

    // Update composer size
    this.composer.setSize(width, height);

    // Update FXAA shader uniforms
    const fxaaPass = this.composer.passes.find(pass => pass instanceof ShaderPass && pass.material.uniforms['resolution']) as ShaderPass;
    if (fxaaPass) {
      fxaaPass.uniforms['resolution'].value.set(1 / width, 1 / height);
    }
    this.gizmo.update();
  }

  /** Starts the rendering loop */
  private startRendering(): void {
    const animate = () => {
      requestAnimationFrame(animate);
      this.controls.update();
      //this.renderer.render(this.scene, this.camera);
      this.composer.render();
      this.gizmo.render();
    };
    animate();
  }
}
