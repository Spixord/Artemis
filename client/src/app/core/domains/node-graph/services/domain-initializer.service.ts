import { inject, Injectable } from '@angular/core';
import { DomainRegistryService } from './domain-registry.service';
import { MaterialXDomainConfigService } from '@core/domains/materialx/services/materialx-domain-config.service';
import { GeometryDomainConfigService } from '@core/domains/geometry/services/geometry-domain-config.service';
import { ModelingDomainConfigService } from '@core/domains/modeling/services/model-domain-config.service';
import { NodeGraphDomain } from '@core/domains/node-graph/types/node-graph.types';

@Injectable()
export class DomainInitializerService {
    private domainRegistryService = inject(DomainRegistryService);
    private geometryDomainConfigService = inject(GeometryDomainConfigService);
    private materialXDomainConfigService = inject(MaterialXDomainConfigService);
    private modelingDomainConfigService = inject(ModelingDomainConfigService);

    initialize(domains: NodeGraphDomain[]): void {
        if (domains.includes('Geometry')) {
            this.domainRegistryService.registerDomain('Geometry', this.geometryDomainConfigService.getConfig());
        }

        if (domains.includes('Modeling')) {
            this.domainRegistryService.registerDomain('Modeling', this.modelingDomainConfigService.getConfig());
        }

        if (domains.includes('Material')) {
            this.domainRegistryService.registerDomain('Material', this.materialXDomainConfigService.getConfig());
        }
    }
}
