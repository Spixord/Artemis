import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { ShaderLoaderService } from '@services/core/shader-loader.service';
import {
  EditOperation,
  OperationConfig,
  OperationContext,
  OperationGizmo,
  OperationGizmoRegistry,
  OperationHandler,
  OperationHandlerRegistry,
} from '@core/domains/modeling/types/edit-mode-operation.types';
import {
  BevelOperationHandler,
  ExtrudeOperationHandler,
  InsetOperationHandler,
} from '@core/domains/modeling/tools/extrude/extrude-operation.handler';
import { ExtrudeGizmo } from '../gizmos/extrude.gizmo';

@Injectable({ providedIn: 'root' })
export class EditModeOperationService {
  private readonly shaderLoaderService = inject(ShaderLoaderService);

  private handlers: OperationHandlerRegistry = new Map();
  private gizmos: OperationGizmoRegistry = new Map();

  constructor() {
    this.registerHandlers();
  }

  private registerHandlers(): void {
    this.handlers.set(EditOperation.EXTRUDE, new ExtrudeOperationHandler());
    this.handlers.set(EditOperation.INSET, new InsetOperationHandler());
    this.handlers.set(EditOperation.BEVEL, new BevelOperationHandler());
  }

  registerGizmo(operation: EditOperation, gizmo: OperationGizmo): void {
    this.gizmos.set(operation, gizmo);
  }

  getHandler(operation: EditOperation): OperationHandler | null {
    return this.handlers.get(operation) || null;
  }

  getGizmo(operation: EditOperation): OperationGizmo | null {
    let gizmo = this.gizmos.get(operation);

    // Lazy initialize gizmo if not already created
    if (!gizmo) {
      switch (operation) {
        case EditOperation.EXTRUDE:
          gizmo = new ExtrudeGizmo(this.shaderLoaderService);
          this.gizmos.set(operation, gizmo);
          console.log('Lazily created ExtrudeSdfCircleGizmo');
          break;
        case EditOperation.INSET:
          console.warn('Inset gizmo not yet implemented');
          return null;
        case EditOperation.BEVEL:
          console.warn('Bevel gizmo not yet implemented');
          return null;
      }
    }

    return gizmo || null;
  }

  canExecute(operation: EditOperation, context: OperationContext): boolean {
    const handler = this.getHandler(operation);
    if (!handler) return false;
    return handler.canExecute(context);
  }

  buildOperationParams(
    operation: EditOperation,
    config: OperationConfig,
  ): any | null {
    const handler = this.getHandler(operation);
    if (!handler) return null;
    return handler.buildParams(config);
  }

  buildOperationSelection(
    operation: EditOperation,
    context: OperationContext,
  ): any | null {
    const handler = this.getHandler(operation);
    if (!handler) return null;
    return handler.buildSelection(context);
  }

  /**
   * Convenience alias for buildOperationSelection
   */
  buildSelection(
    operation: EditOperation,
    context: OperationContext,
  ): any | null {
    return this.buildOperationSelection(operation, context);
  }

  /**
   * Convenience alias for buildOperationParams
   */
  buildParams(operation: EditOperation, config: OperationConfig): any | null {
    return this.buildOperationParams(operation, config);
  }

  async visualizeGizmo(
    operation: EditOperation,
    center: THREE.Vector3,
    normal: THREE.Vector3,
  ): Promise<THREE.Object3D | null> {
    const gizmo = this.getGizmo(operation);
    if (!gizmo) {
      console.error(`No gizmo found for operation: ${operation}`);
      return null;
    }

    console.log(`Visualizing gizmo for operation: ${operation}`);
    await gizmo.visualize(center, normal);
    const obj = gizmo.getObject();
    console.log(`Gizmo object returned:`, obj);
    return obj;
  }

  disposeGizmo(operation: EditOperation): void {
    const gizmo = this.getGizmo(operation);
    if (gizmo) {
      gizmo.dispose();
      console.log(`Disposed gizmo for operation: ${operation}`);
    }
  }
}
