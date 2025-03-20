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
  private _scene: THREE.Scene;
  private _camera!: THREE.PerspectiveCamera;
  private _renderer!: THREE.WebGLRenderer;
  private _controls!: OrbitControls;
  private _gridHelper!: THREE.GridHelper;
  private _axesHelper!: THREE.Group;
  private _gizmo!: ViewportGizmo;

  // Post-processing
  private _composer!: EffectComposer;
  private _outlinePass!: OutlinePass;

  // Scene readiness tracker
  private sceneReady = new BehaviorSubject<boolean>(false);
  public sceneReady$ = this.sceneReady.asObservable(); // Observable for components

  // Selection properties
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private selectedObject: THREE.Object3D | null = null;

  // Event emitter for object selection
  public objectSelected = new EventEmitter<THREE.Object3D | null>();

  // Event emitter for camera movements to notify the gizmo
  public cameraChanged = new EventEmitter<void>();


  constructor() {
    this._scene = new THREE.Scene();
  }

  /** Public getters for essential scene objects */
  public get scene(): THREE.Scene {
    return this._scene;
  }

  public get camera(): THREE.PerspectiveCamera {
    return this._camera;
  }

  public get renderer(): THREE.WebGLRenderer {
    return this._renderer;
  }

  public get controls(): OrbitControls {
    return this._controls;
  }

  /** Initializes the scene, camera, and renderer */
  public initScene(container: HTMLElement): void {
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Create camera
    this._camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    this._camera.position.set(10, 10, 5);
    this._camera.lookAt(0, 0, 10);
    this._camera.up.set(0, 0, 1);

    // Create renderer
    this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this._renderer.setSize(width, height);
    this._renderer.setPixelRatio(window.devicePixelRatio);
    this._renderer.shadowMap.enabled = true;
    container.appendChild(this._renderer.domElement);

    // Setup post-processing
    this.setupPostProcessing(width, height);

    // Add orbit controls
    this._controls = new OrbitControls(this._camera, this._renderer.domElement);
    this._controls.enableDamping = true;
    this._controls.dampingFactor = 0.1;
    this._controls.screenSpacePanning = false;
    this._controls.maxPolarAngle = Math.PI;

    // Notify on camera changes
    this._controls.addEventListener('change', () => {
      this.cameraChanged.emit();
    });

    // Setup viewport gizmo
    this._gizmo = new ViewportGizmo(this._camera, this._renderer, {
      className: 'responsive-gizmo',
    });
    this._gizmo.attachControls(this._controls);

    // Handle window resize
    window.addEventListener('resize', () => this.onWindowResize());

    // Add click listener for object selection
    this._renderer.domElement.addEventListener('click', (event) =>
      this.onMouseClick(event)
    );

    // Initialize grid and axis helpers
    this.updateGrid(10);

    // Start rendering loop
    this.startRendering();

    // Notify components that the scene is ready
    this.sceneReady.next(true);
  }

  private setupPostProcessing(width: number, height: number): void {
    // Create effect composer
    this._composer = new EffectComposer(this._renderer);

    // Add render pass
    const renderPass = new RenderPass(this._scene, this._camera);
    this._composer.addPass(renderPass);

    // Add outline pass
    this._outlinePass = new OutlinePass(
      new THREE.Vector2(width, height),
      this._scene,
      this._camera
    );
    this._outlinePass.edgeStrength = 3.0;
    this._outlinePass.edgeGlow = 0.0;
    this._outlinePass.edgeThickness = 1.0;
    this._outlinePass.pulsePeriod = 0;
    this._outlinePass.visibleEdgeColor.set(new THREE.Color(0x8A2BE2)); // Purple (BlueViolet)
    this._outlinePass.hiddenEdgeColor.set(new THREE.Color(0x190280));
    this._composer.addPass(this._outlinePass);

    // Add FXAA shader pass for anti-aliasing
    const fxaaPass = new ShaderPass(FXAAShader);
    fxaaPass.uniforms['resolution'].value.set(1 / width, 1 / height);
    fxaaPass.renderToScreen = true;
    this._composer.addPass(fxaaPass);
  }


  /** Manually trigger camera changed event */
  public triggerCameraChanged(): void {
    this.cameraChanged.emit();
  }

  /** Handle mouse click for object selection */
  private onMouseClick(event: MouseEvent): void {
    const rect = this._renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this._camera);

    const intersects = this.raycaster.intersectObjects(
      this._scene.children,
      true
    );
    this.clearSelection();

    if (intersects.length > 0) {
      const selectedObject = intersects.find((obj) => {
        return (
          obj.object.type === 'Mesh' &&
          obj.object.parent?.name !== 'gridHelper' &&
          obj.object.parent?.name !== 'axesHelper'
        );
      });

      if (selectedObject) {
        let topObject = selectedObject.object;
        while (topObject.parent && topObject.parent !== this._scene) {
          topObject = topObject.parent;
        }
        this.selectObject(topObject);
      }
    }
    this.objectSelected.emit(this.selectedObject);
  }

   /** Select an object and set its outline */
  private selectObject(object: THREE.Object3D): void {
    this.selectedObject = object;
    if (this._outlinePass) {
      this._outlinePass.selectedObjects = [object];
    }
  }





  /** Clear the current selection */
  public clearSelection(): void {
    this.selectedObject = null;
    if (this._outlinePass) {
      this._outlinePass.selectedObjects = [];
    }
  }

  /** Get the currently selected object */
  public getSelectedObject(): THREE.Object3D | null {
    return this.selectedObject;
  }

  /** Updates the grid and axes based on model size */
  public updateGrid(modelSize: number): void {
    if (!this._scene) return;

    const oldGrid = this._scene.getObjectByName('gridHelper');
    if (oldGrid) this._scene.remove(oldGrid);
    const oldAxes = this._scene.getObjectByName('axesHelper');
    if (oldAxes) this._scene.remove(oldAxes);

    const gridSize = Math.max(100, modelSize * 2);
    const divisions = Math.max(50, gridSize / 10);

    this._gridHelper = new THREE.GridHelper(
      gridSize,
      divisions,
      0xffffff,
      0xA9A9A9
    );
    this._gridHelper.name = 'gridHelper';
    this._gridHelper.rotation.x = Math.PI / 2;
    this._scene.add(this._gridHelper);

    this._axesHelper = new THREE.Group();
    this._axesHelper.name = 'axesHelper';

    const xAxisMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
    const xAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-gridSize / 2, 0, 0),
      new THREE.Vector3(gridSize / 2, 0, 0),
    ]);
    const xAxis = new THREE.Line(xAxisGeometry, xAxisMaterial);
    this._axesHelper.add(xAxis);

    const yAxisMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -gridSize / 2, 0),
      new THREE.Vector3(0, gridSize / 2, 0),
    ]);
    const yAxis = new THREE.Line(yAxisGeometry, yAxisMaterial);
    this._axesHelper.add(yAxis);

    this._scene.add(this._axesHelper);
  }

   /** Handles window resize events */
  private onWindowResize(): void {
    const container = this._renderer.domElement.parentElement;
    if (!container) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    this._camera.aspect = width / height;
    this._camera.updateProjectionMatrix();
    this._renderer.setSize(width, height);
    this._composer.setSize(width, height);

    const fxaaPass = this._composer.passes.find(
      (pass) =>
        pass instanceof ShaderPass &&
        pass.material.uniforms['resolution']
    ) as ShaderPass;
    if (fxaaPass) {
      fxaaPass.uniforms['resolution'].value.set(1 / width, 1 / height);
    }
    this._gizmo.update();
  }

  /** Starts the animation loop */
  private startRendering(): void {
    const animate = () => {
      requestAnimationFrame(animate);
      this._controls.update();
      this._composer.render();
      this._gizmo.render();
    };
    animate();
  }
}
