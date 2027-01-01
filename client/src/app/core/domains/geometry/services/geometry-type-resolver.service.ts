import { Injectable } from '@angular/core';
import { ITypeResolver, NodeGraphDomain } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({
    providedIn: 'root',
})
export class GeometryTypeResolverService extends ITypeResolver {
    private readonly compatibilityMap: Record<string, string[]> = {
        Mesh: ['Mesh'],
        Float: ['Float'],
        Vec3: ['Vec3'],
        Mat4: ['Mat4'],
    };

    isCompatible(fromType: string, toType: string): boolean {
        if (fromType === toType) {
            return true;
        }
        return this.compatibilityMap[fromType]?.includes(toType) || false;
    }

    getGraphType(): NodeGraphDomain {
        return 'Geometry';
    }
}
