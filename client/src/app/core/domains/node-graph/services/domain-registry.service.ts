import { inject, Injectable } from '@angular/core';
import { IDomainConfig, IInputControlRenderer, INodeRenderer, NodeGraphDomain } from '../types/node-graph.types';
import { ConnectionCoreService } from './connection-core.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

@Injectable()
export class DomainRegistryService {
    private readonly connectionCoreService = inject(ConnectionCoreService);
    private readonly graphSessionService = inject(GraphSessionService);

    private domainConfigs = new Map<NodeGraphDomain, IDomainConfig>();

    readonly currentDomain = this.graphSessionService.currentDomain;

    registerDomain(graphType: NodeGraphDomain, config: IDomainConfig): void {
        this.domainConfigs.set(graphType, config);

        // Initialize connection core if this is the current domain
        if (graphType === this.currentDomain()) {
            this.activateDomain(graphType);
        }
    }

    switchDomain(graphType: NodeGraphDomain): boolean {
        const config = this.domainConfigs.get(graphType);

        if (!config) {
            console.error(`Domain not registered: ${graphType}`);
            return false;
        }

        this.activateDomain(graphType);
        this.graphSessionService.switchDomain(graphType);

        return true;
    }

    getDomainConfig(domain?: NodeGraphDomain): IDomainConfig | null {
        const d = domain || this.currentDomain();
        return this.domainConfigs.get(d) || null;
    }

    getNodeRenderer(domain?: NodeGraphDomain): INodeRenderer | null {
        const config = this.getDomainConfig(domain);
        return config?.nodeRenderer || null;
    }

    getInputControlRenderers(domain?: NodeGraphDomain): Map<string, IInputControlRenderer> {
        const config = this.getDomainConfig(domain);
        return config?.inputControlRenderers || new Map();
    }

    getSocketColorMap(domain?: NodeGraphDomain): Map<string, string> {
        const config = this.getDomainConfig(domain);
        return config?.socketColorMap || new Map();
    }

    getRegisteredDomains(): NodeGraphDomain[] {
        return Array.from(this.domainConfigs.keys());
    }

    private activateDomain(graphType: NodeGraphDomain): void {
        const config = this.domainConfigs.get(graphType);
        if (config) {
            this.connectionCoreService.setTypeResolver(config.typeResolver);
            this.connectionCoreService.setConnectionHandler(config.connectionHandler);
        }
    }
}
