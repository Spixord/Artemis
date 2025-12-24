import { inject, Injectable } from '@angular/core';
import { DomainRegistryService } from './domain-registry.service';
import { MaterialXDomainConfigService } from '@core/domains/materialx/services/materialx-domain-config.service';

@Injectable({ providedIn: 'root' })
export class DomainInitializerService {
  private registry = inject(DomainRegistryService);
  private materialXConfig = inject(MaterialXDomainConfigService);

  initialize(): void {
    this.registry.registerDomain('Material', this.materialXConfig.getConfig());
    this.registry.switchDomain('Material');
    console.log('Domains initialized:', this.registry.getRegisteredDomains());
  }
}
