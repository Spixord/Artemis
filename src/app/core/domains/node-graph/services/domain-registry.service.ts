import { inject, Injectable } from '@angular/core';
import {
  IDomainConfig,
  IInputControlRenderer,
  INodeRenderer,
  NodeDefinition,
  NodeGraphType
} from '../types/node-graph.types';
import { ConnectionCoreService } from './connection-core.service';
import { GraphCoreService } from './graph-core.service';

@Injectable({ providedIn: 'root' })
export class DomainRegistryService {
  private readonly connectionCoreService = inject(ConnectionCoreService);
  private readonly graphCoreService = inject(GraphCoreService);

  private domainConfigs = new Map<NodeGraphType, IDomainConfig>();

  private definitions = new Map<string, NodeDefinition>();
  private numericIdMap = new Map<string, number>();
  private nextNumeric = 1;
  private currentDomain: NodeGraphType = 'Geometry';

  registerNodeDefinition(def: NodeDefinition): void {
    const copy = { ...def };
    if (!copy.numericId) {
      copy.numericId = this.nextNumeric++;
    }
    this.definitions.set(copy.id, copy);
    this.numericIdMap.set(copy.id, copy.numericId!);
  }

  getNodeDefinition(nodeDefId: string): NodeDefinition | undefined {
    return this.definitions.get(nodeDefId);
  }

  resolveNumericId(nodeDefId: string): number {
    return this.numericIdMap.get(nodeDefId) ?? 0;
  }

  registerDomain(graphType: NodeGraphType, config: IDomainConfig): void {
    this.domainConfigs.set(graphType, config);

    // Initialize connection core if this is the current domain
    if (graphType === this.currentDomain) {
      this.activateDomain(graphType);
    }
  }

  switchDomain(graphType: NodeGraphType): boolean {
    const config = this.domainConfigs.get(graphType);
    if (!config) {
      console.error(`Domain not registered: ${graphType}`);
      return false;
    }
    this.currentDomain = graphType;
    this.activateDomain(graphType);

    this.graphCoreService.switchDomain(graphType);

    return true;
  }

  getCurrentDomain(): NodeGraphType {
    return this.currentDomain;
  }

  getDomainConfig(domain?: NodeGraphType): IDomainConfig | null {
    const d = domain || this.currentDomain;
    return this.domainConfigs.get(d) || null;
  }

  getNodeRenderer(domain?: NodeGraphType): INodeRenderer | null {
    const config = this.getDomainConfig(domain);
    return config?.nodeRenderer || null;
  }

  getInputControlRenderers(domain?: NodeGraphType): Map<string, IInputControlRenderer> {
    const config = this.getDomainConfig(domain);
    return config?.inputControlRenderers || new Map();
  }

  getSocketColorMap(domain?: NodeGraphType): Map<string, string> {
    const config = this.getDomainConfig(domain);
    return config?.socketColorMap || new Map();
  }

  getRegisteredDomains(): NodeGraphType[] {
    return Array.from(this.domainConfigs.keys());
  }

  private activateDomain(graphType: NodeGraphType): void {
    const config = this.domainConfigs.get(graphType);
    if (config) {
      this.connectionCoreService.setTypeResolver(config.typeResolver);
      this.connectionCoreService.setConnectionHandler(config.connectionHandler);
    }
  }
}
