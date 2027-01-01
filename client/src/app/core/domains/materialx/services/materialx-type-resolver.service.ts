import { Injectable } from '@angular/core';
import { ITypeResolver, NodeGraphDomain } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({
    providedIn: 'root',
})
export class MaterialXTypeResolverService extends ITypeResolver {
    private readonly compatibilityMap: Record<string, string[]> = {
        float: ['color3', 'vector3'],
        color3: ['vector3'],
        vector3: ['color3'],
    };

    isCompatible(fromType: string, toType: string): boolean {
        if (fromType === toType) {
            return true;
        }
        return this.compatibilityMap[fromType]?.includes(toType) || false;
    }

    getGraphType(): NodeGraphDomain {
        return 'Material';
    }
}
