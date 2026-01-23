import * as THREE from 'three';
import { OverlayType } from '@core/domains/modeling/types/overlay.types';

export enum EditOperation {
  EXTRUDE = 'extrude',
  INSET = 'inset',
  BEVEL = 'bevel',
}

export interface OperationConfig {
  distance: number;

  [key: string]: any;
}

export interface OperationContext {
  targetMesh: THREE.Mesh;
  selectionIndices: number[];
  selectionType: OverlayType;
  wasmHandle: number;
  triangleIndices: number[];
  topologyData: any;
}

export interface OperationHandler {
  canExecute(context: OperationContext): boolean;

  buildParams(config: OperationConfig): any;

  buildSelection(context: OperationContext): any;
}

export interface OperationGizmo {
  visualize(center: THREE.Vector3, normal: THREE.Vector3): Promise<void>;

  getObject(): THREE.Object3D | null;

  dispose(): void;
}

// Registry map type
export type OperationHandlerRegistry = Map<EditOperation, OperationHandler>;
export type OperationGizmoRegistry = Map<EditOperation, OperationGizmo>;
