import { BaseExtension, SerializationContext } from './base-extension';

export interface ModifierEntry {
  id: string;
  type: string;
  parameters: Record<string, unknown>;
  applied?: boolean;
}

export class ModifierExtension extends BaseExtension<ModifierEntry[]> {
  public readonly name = 'EXT_platform_modifiers';

  public serialize(
    context: SerializationContext,
    params?: { modifiers?: ModifierEntry[] },
  ) {
    // Exporter supplies parameter list - don't compute it here
    return params?.modifiers ?? [];
  }

  public override validate(data: ModifierEntry[]) {
    return (
      Array.isArray(data) && data.every((m) => m.id && m.type && m.parameters)
    );
  }
}
