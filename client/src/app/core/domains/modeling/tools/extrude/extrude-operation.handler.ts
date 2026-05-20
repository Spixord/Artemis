import {
  OperationConfig,
  OperationContext,
  OperationHandler,
} from '../../types/edit-mode-operation.types';

export class ExtrudeOperationHandler implements OperationHandler {
  canExecute(context: OperationContext): boolean {
    return (
      !!context.wasmHandle &&
      context.triangleIndices.length > 0 &&
      !!context.topologyData
    );
  }

  buildParams(config: OperationConfig): any {
    return {
      distance: config.distance || 0,
      mode: 'VertexNormal',
      create_caps: true,
      merge_distance: 0.0001,
    };
  }

  buildSelection(context: OperationContext): any {
    // Convert triangle indices to unique face IDs
    const topologyData = context.topologyData;
    if (!topologyData || !topologyData.triangleFaceIds) {
      console.error('No topology data to map triangles to faces');
      return {
        scope: 'Face',
        handles: [],
      };
    }

    // Build set of unique face IDs from triangle indices
    const faceSet = new Set<number>();
    for (const triIdx of context.triangleIndices) {
      if (triIdx < topologyData.triangleFaceIds.length) {
        const faceId = topologyData.triangleFaceIds[triIdx];
        faceSet.add(faceId);
      }
    }

    const faceHandles = Array.from(faceSet).sort((a, b) => a - b);

    console.log('Triangle indices:', context.triangleIndices);
    console.log('Mapped to faces:', faceHandles);

    return {
      scope: 'Face',
      handles: faceHandles,
    };
  }
}

export class InsetOperationHandler implements OperationHandler {
  canExecute(context: OperationContext): boolean {
    return (
      !!context.wasmHandle &&
      context.triangleIndices.length > 0 &&
      !!context.topologyData
    );
  }

  buildParams(config: OperationConfig): any {
    return {
      amount: config.distance || 0,
      depth: 0,
      mode: 'VertexNormal',
    };
  }

  buildSelection(context: OperationContext): any {
    const topologyData = context.topologyData;
    if (!topologyData || !topologyData.triangleFaceIds) {
      return {
        scope: 'Face',
        handles: [],
      };
    }

    const faceSet = new Set<number>();
    for (const triIdx of context.triangleIndices) {
      if (triIdx < topologyData.triangleFaceIds.length) {
        const faceId = topologyData.triangleFaceIds[triIdx];
        faceSet.add(faceId);
      }
    }

    return {
      scope: 'Face',
      handles: Array.from(faceSet).sort((a, b) => a - b),
    };
  }
}

export class BevelOperationHandler implements OperationHandler {
  canExecute(context: OperationContext): boolean {
    return (
      !!context.wasmHandle &&
      context.triangleIndices.length > 0 &&
      !!context.topologyData
    );
  }

  buildParams(config: OperationConfig): any {
    return {
      amount: config.distance || 0,
      segments: 1,
      profile: 0.5,
    };
  }

  buildSelection(context: OperationContext): any {
    const topologyData = context.topologyData;
    if (!topologyData || !topologyData.triangleFaceIds) {
      return {
        scope: 'Face',
        handles: [],
      };
    }

    const faceSet = new Set<number>();
    for (const triIdx of context.triangleIndices) {
      if (triIdx < topologyData.triangleFaceIds.length) {
        const faceId = topologyData.triangleFaceIds[triIdx];
        faceSet.add(faceId);
      }
    }

    return {
      scope: 'Face',
      handles: Array.from(faceSet).sort((a, b) => a - b),
    };
  }
}
