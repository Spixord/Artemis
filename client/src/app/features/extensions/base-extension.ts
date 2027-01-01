import * as THREE from 'three';

export interface SerializationContext {
  scene: THREE.Scene;
  objects: THREE.Object3D[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
  geometries: THREE.BufferGeometry[];
  nodeIndexMap: Map<string, number>;
  materialIndexMap: Map<string, number>;
  textureIndexMap: Map<string, number>;
}

export abstract class BaseExtension<TSerialized = any> {
  public abstract readonly name: string;

  /**
   * Convert scene context into serializable extension payload.
   **/
  public abstract serialize(
    context: SerializationContext,
    params?: Record<string, unknown>,
  ): TSerialized | undefined;

  /**
   * Read extension payload back
   **/
  public deserialize?(data: TSerialized, context?: SerializationContext): void;

  public validate?(data: TSerialized): boolean;
}
