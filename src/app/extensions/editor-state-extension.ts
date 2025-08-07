import * as THREE from 'three';
import { BaseExtension } from './base-extension';
import {
  SerializationContext,
  DeserializationContext,
  ValidationResult,
  ExtensionSchema,
} from '../interfaces/scene-extensions';
import {
  EditorStateExtension as EditorStateExtensionData,
  EditorCamera,
  LightingSetup,
  ViewportSettings,
} from '../interfaces/scene-format';

/**
 * Editor state extension - stores camera positions, lighting setups, viewport settings
 * Extension name: EDITOR_state
 */
export class EditorStateExtension extends BaseExtension {
  readonly name = 'EDITOR_state';
  readonly version = '1.0.0';
  readonly required = false;

  private stateData: EditorStateExtensionData | null = null;

  serialize(context: SerializationContext): EditorStateExtensionData {
    const cameras = this.extractCameras(context);
    const lighting = this.extractLighting(context);
    const viewport = this.extractViewport(context);

    return {
      cameras,
      lighting,
      viewport,
    };
  }

  deserialize(
    data: EditorStateExtensionData,
    context: DeserializationContext,
  ): void {
    this.stateData = data;

    // Apply editor state to scene
    this.applyCameras(data.cameras, context);
    this.applyLighting(data.lighting, context);
    // Viewport settings are typically applied by editor UI
  }

  validate(data: any): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate cameras
    if (data.cameras) {
      if (!Array.isArray(data.cameras)) {
        errors.push('Cameras must be an array');
      } else {
        data.cameras.forEach((camera: any, index: number) => {
          const cameraErrors = this.validateCamera(camera, index);
          errors.push(...cameraErrors);
        });
      }
    }

    // Validate lighting
    if (data.lighting) {
      if (typeof data.lighting !== 'object') {
        errors.push('Lighting must be an object');
      } else {
        const lightingErrors = this.validateLighting(data.lighting);
        errors.push(...lightingErrors);
      }
    }

    // Validate viewport
    if (data.viewport) {
      if (typeof data.viewport !== 'object') {
        errors.push('Viewport must be an object');
      } else {
        const viewportErrors = this.validateViewport(data.viewport);
        errors.push(...viewportErrors);
      }
    }

    return this.createValidationResult(errors, warnings);
  }

  getSchema(): ExtensionSchema {
    return {
      type: 'object',
      properties: {
        cameras: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              position: {
                type: 'array',
                items: { type: 'number' },
                minItems: 3,
                maxItems: 3,
              },
              target: {
                type: 'array',
                items: { type: 'number' },
                minItems: 3,
                maxItems: 3,
              },
              up: {
                type: 'array',
                items: { type: 'number' },
                minItems: 3,
                maxItems: 3,
              },
              fov: { type: 'number', minimum: 1, maximum: 180 },
              near: { type: 'number', minimum: 0.001 },
              far: { type: 'number', minimum: 1 },
            },
            required: ['name', 'position', 'target', 'up'],
          },
        },
        lighting: {
          type: 'object',
          properties: {
            environmentMap: { type: 'string' },
            exposure: { type: 'number', minimum: 0 },
            shadows: { type: 'boolean' },
            ambientIntensity: { type: 'number', minimum: 0 },
          },
          required: ['exposure', 'shadows', 'ambientIntensity'],
        },
        viewport: {
          type: 'object',
          properties: {
            shadingMode: {
              type: 'string',
              enum: ['SOLID', 'WIREFRAME', 'MATERIAL', 'RENDERED'],
            },
            showGrid: { type: 'boolean' },
            showAxes: { type: 'boolean' },
            gridSize: { type: 'number', minimum: 0.1 },
          },
          required: ['shadingMode', 'showGrid', 'showAxes', 'gridSize'],
        },
      },
    };
  }

  // getSpecificationUrl(): string | null {
  //   return 'https://docs.your-editor.com/extensions/editor-state';
  // }

  /**
   * Get stored state data (after deserialization)
   */
  getStateData(): EditorStateExtensionData | null {
    return this.stateData;
  }

  private extractCameras(context: SerializationContext): EditorCamera[] {
    const cameras: EditorCamera[] = [];

    // Extract cameras from scene
    context.scene.traverse((object) => {
      if (object instanceof THREE.PerspectiveCamera) {
        const camera = this.extractPerspectiveCamera(object);
        cameras.push(camera);
      } else if (object instanceof THREE.OrthographicCamera) {
        const camera = this.extractOrthographicCamera(object);
        cameras.push(camera);
      }
    });

    // If no cameras found, create a default one
    if (cameras.length === 0) {
      cameras.push(this.createDefaultCamera());
    }

    return cameras;
  }

  private extractPerspectiveCamera(
    camera: THREE.PerspectiveCamera,
  ): EditorCamera {
    // Calculate target by projecting forward from camera
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const target = camera.position.clone().add(direction.multiplyScalar(10));

    return {
      name: camera.name || 'Perspective Camera',
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: [target.x, target.y, target.z],
      up: [camera.up.x, camera.up.y, camera.up.z],
      fov: camera.fov,
      near: camera.near,
      far: camera.far,
    };
  }

  private extractOrthographicCamera(
    camera: THREE.OrthographicCamera,
  ): EditorCamera {
    // Calculate target by projecting forward from camera
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const target = camera.position.clone().add(direction.multiplyScalar(10));

    return {
      name: camera.name || 'Orthographic Camera',
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: [target.x, target.y, target.z],
      up: [camera.up.x, camera.up.y, camera.up.z],
      // No fov, near, far for orthographic - they're handled differently
    };
  }

  private createDefaultCamera(): EditorCamera {
    return {
      name: 'Default Camera',
      position: [10, 10, 10],
      target: [0, 0, 0],
      up: [0, 1, 0],
      fov: 50,
      near: 0.1,
      far: 1000,
    };
  }

  private extractLighting(context: SerializationContext): LightingSetup {
    let ambientIntensity = 0.4; // Default
    let shadows = false;
    let exposure = 1.0;
    let environmentMap: string | undefined;

    context.scene.traverse((object) => {
      if (object instanceof THREE.AmbientLight) {
        ambientIntensity = object.intensity;
      } else if (object instanceof THREE.DirectionalLight) {
        shadows = shadows || object.castShadow;
      } else if (object instanceof THREE.HemisphereLight) {
        ambientIntensity = Math.max(ambientIntensity, object.intensity);
      }
    });

    // Check for environment map on scene or renderer
    if (context.scene.environment) {
      environmentMap = 'scene_environment'; // Placeholder
    }

    return {
      environmentMap,
      exposure,
      shadows,
      ambientIntensity,
    };
  }

  private extractViewport(context: SerializationContext): ViewportSettings {
    // These are typically editor UI settings, not stored in scene
    // Return sensible defaults that can be overridden by editor preferences
    return {
      shadingMode: 'MATERIAL',
      showGrid: true,
      showAxes: true,
      gridSize: 1.0,
    };
  }

  private applyCameras(
    cameras: EditorCamera[],
    context: DeserializationContext,
  ): void {
    // This is typically handled by the editor UI
    // Store camera data for later retrieval
    cameras.forEach((cameraData) => {
      // Could create Three.js cameras and add to scene if needed
      const camera = this.createThreeCameraFromData(cameraData);
      camera.name = cameraData.name;
      camera.userData = { isEditorCamera: true };

      // Add to scene for reference (editor can decide whether to use)
      // context.gltf scene would need to be accessible here
    });
  }

  private applyLighting(
    lighting: LightingSetup,
    context: DeserializationContext,
  ): void {
    // Apply lighting settings to scene lights
    Object.values(context.nodeMap).forEach((node) => {
      if (node instanceof THREE.AmbientLight) {
        node.intensity = lighting.ambientIntensity;
      } else if (node instanceof THREE.DirectionalLight) {
        node.castShadow = lighting.shadows;
      }
    });

    // Store lighting setup in scene userData for editor reference
    if (context.gltf.scenes && context.gltf.scenes[0]) {
      if (!context.gltf.scenes[0].extensions) {
        context.gltf.scenes[0].extensions = {};
      }
      context.gltf.scenes[0].extensions.lightingSetup = lighting;
    }
  }

  private createThreeCameraFromData(cameraData: EditorCamera): THREE.Camera {
    if (cameraData.fov !== undefined) {
      // Perspective camera
      const camera = new THREE.PerspectiveCamera(
        cameraData.fov,
        1, // aspect ratio will be set by renderer
        cameraData.near || 0.1,
        cameraData.far || 1000,
      );

      camera.position.set(...cameraData.position);
      camera.up.set(...cameraData.up);
      camera.lookAt(new THREE.Vector3(...cameraData.target));

      return camera;
    } else {
      // Orthographic camera
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);

      camera.position.set(...cameraData.position);
      camera.up.set(...cameraData.up);
      camera.lookAt(new THREE.Vector3(...cameraData.target));

      return camera;
    }
  }

  private validateCamera(camera: any, index: number): string[] {
    const errors: string[] = [];
    const prefix = `Camera[${index}]`;

    const requiredFields = ['name', 'position', 'target', 'up'];
    const fieldErrors = this.validateRequiredFields(camera, requiredFields);
    errors.push(...fieldErrors.map((err) => `${prefix}: ${err}`));

    // Validate vector arrays
    const vectorFields = ['position', 'target', 'up'];
    for (const field of vectorFields) {
      if (camera[field]) {
        if (!Array.isArray(camera[field]) || camera[field].length !== 3) {
          errors.push(`${prefix}: ${field} must be array of 3 numbers`);
        } else if (!camera[field].every((n: any) => typeof n === 'number')) {
          errors.push(`${prefix}: ${field} must contain only numbers`);
        }
      }
    }

    // Validate optional numeric fields
    if (camera.fov !== undefined) {
      if (
        typeof camera.fov !== 'number' ||
        camera.fov <= 0 ||
        camera.fov >= 180
      ) {
        errors.push(`${prefix}: fov must be a number between 0 and 180`);
      }
    }

    if (camera.near !== undefined) {
      if (typeof camera.near !== 'number' || camera.near <= 0) {
        errors.push(`${prefix}: near must be a positive number`);
      }
    }

    if (camera.far !== undefined) {
      if (typeof camera.far !== 'number' || camera.far <= 0) {
        errors.push(`${prefix}: far must be a positive number`);
      }
    }

    if (
      camera.near !== undefined &&
      camera.far !== undefined &&
      camera.near >= camera.far
    ) {
      errors.push(`${prefix}: near must be less than far`);
    }

    return errors;
  }

  private validateLighting(lighting: any): string[] {
    const errors: string[] = [];

    if (lighting.exposure !== undefined) {
      if (typeof lighting.exposure !== 'number' || lighting.exposure < 0) {
        errors.push('Lighting exposure must be a non-negative number');
      }
    }

    if (
      lighting.shadows !== undefined &&
      typeof lighting.shadows !== 'boolean'
    ) {
      errors.push('Lighting shadows must be a boolean');
    }

    if (lighting.ambientIntensity !== undefined) {
      if (
        typeof lighting.ambientIntensity !== 'number' ||
        lighting.ambientIntensity < 0
      ) {
        errors.push('Ambient intensity must be a non-negative number');
      }
    }

    if (
      lighting.environmentMap !== undefined &&
      typeof lighting.environmentMap !== 'string'
    ) {
      errors.push('Environment map must be a string');
    }

    return errors;
  }

  private validateViewport(viewport: any): string[] {
    const errors: string[] = [];

    const validShadingModes = ['SOLID', 'WIREFRAME', 'MATERIAL', 'RENDERED'];
    if (
      viewport.shadingMode &&
      !validShadingModes.includes(viewport.shadingMode)
    ) {
      errors.push(`Invalid shading mode: ${viewport.shadingMode}`);
    }

    if (
      viewport.showGrid !== undefined &&
      typeof viewport.showGrid !== 'boolean'
    ) {
      errors.push('showGrid must be a boolean');
    }

    if (
      viewport.showAxes !== undefined &&
      typeof viewport.showAxes !== 'boolean'
    ) {
      errors.push('showAxes must be a boolean');
    }

    if (viewport.gridSize !== undefined) {
      if (typeof viewport.gridSize !== 'number' || viewport.gridSize <= 0) {
        errors.push('gridSize must be a positive number');
      }
    }

    return errors;
  }
}
