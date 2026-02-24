import { inject, Injectable } from '@angular/core';
import { DomainRegistryService } from './domain-registry.service';
import { MaterialXDomainConfigService } from '@core/domains/materialx/services/materialx-domain-config.service';
import { GeometryDomainConfigService } from '@core/domains/geometry/services/geometry-domain-config.service';

@Injectable({ providedIn: 'root' })
export class DomainInitializerService {
  private registry = inject(DomainRegistryService);
  private geometryDomainConfigService = inject(GeometryDomainConfigService);
  private materialXDomainConfigService = inject(MaterialXDomainConfigService);

  initialize(): void {
    this.registry.registerDomain('Geometry', this.geometryDomainConfigService.getConfig());
    this.registry.registerDomain('Material', this.materialXDomainConfigService.getConfig());
  }
}
