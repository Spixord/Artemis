import { BaseExtension, SerializationContext } from './base-extension';

export interface HierarchyEntry {
  uuid: string;
  name?: string;
  parent?: string | null;
}

export interface HierarchyExtensionData {
  nodes: HierarchyEntry[];
}

export class HierarchyExtension extends BaseExtension<HierarchyExtensionData> {
  public readonly name = 'EXT_platform_hierarchy';

  public serialize(
    context: SerializationContext,
    params?: Record<string, unknown>,
  ): HierarchyExtensionData {
    const nodes: HierarchyEntry[] = [];
    context.scene.traverse((obj: any) => {
      nodes.push({
        uuid: obj.uuid,
        name: obj.name || undefined,
        parent: obj.parent ? obj.parent.uuid : null,
      });
    });
    return { nodes };
  }

  public override validate(data: HierarchyExtensionData) {
    return Array.isArray(data.nodes);
  }
}
