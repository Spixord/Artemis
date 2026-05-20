import { inject, Injectable } from '@angular/core';
import { DomainRegistryService } from './domain-registry.service';
import { MaterialXDomainConfigService } from '@core/domains/materialx/services/materialx-domain-config.service';
import { GeometryDomainConfigService } from '@core/domains/geometry/services/geometry-domain-config.service';
import { ModelingDomainConfigService } from '@core/domains/modeling/services/model-domain-config.service';

@Injectable({ providedIn: 'root' })
export class DomainInitializerService {
  private domainRegistryService = inject(DomainRegistryService);
  private geometryDomainConfigService = inject(GeometryDomainConfigService);
  private materialXDomainConfigService = inject(MaterialXDomainConfigService);
  private modelingDomainConfigService = inject(ModelingDomainConfigService);

  initialize(): void {
    this.domainRegistryService.registerDomain('Geometry', this.geometryDomainConfigService.getConfig());
    this.domainRegistryService.registerDomain('Material', this.materialXDomainConfigService.getConfig());
    this.domainRegistryService.registerDomain('Modeling', this.modelingDomainConfigService.getConfig());
  }
}
