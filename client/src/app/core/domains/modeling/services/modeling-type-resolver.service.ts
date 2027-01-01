import { Injectable } from '@angular/core';
import { ITypeResolver, NodeGraphDomain } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class ModelingTypeResolverService extends ITypeResolver {
    private readonly compat: Record<string, string[]> = {
        Mesh: ['Mesh'],
        Float: ['Float'],
        Int: ['Int'],
        Bool: ['Bool'],
        Vec3: ['Vec3'],
        Selection: ['Selection'],
    };

    isCompatible(fromType: string, toType: string): boolean {
        if (fromType === toType) {
            return true;
        }
        return this.compat[fromType]?.includes(toType) ?? false;
    }

    getGraphType(): NodeGraphDomain {
        return 'Modeling';
    }
}
