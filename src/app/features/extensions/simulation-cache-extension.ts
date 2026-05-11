import { BaseExtension, SerializationContext } from './base-extension';

export interface SimulationCacheEntry {
  id: string;
  type: 'vdb' | 'mesh-frames' | 'particles' | 'cloth';
  startFrame: number;
  endFrame: number;
  sampleRate: number;
  cacheUris: Array<{ frame: number; uri: string }>;
  format?: string;
}

export class SimulationCacheExtension extends BaseExtension<
  SimulationCacheEntry[]
> {
  public readonly name = 'EXT_platform_simulation_cache';

  public serialize(
    context: SerializationContext,
    params?: { simulations?: SimulationCacheEntry[] },
  ) {
    return params?.simulations ?? [];
  }

  public override validate(data: SimulationCacheEntry[]) {
    return (
      Array.isArray(data) &&
      data.every(
        (s) => s.id && s.type && s.cacheUris && Array.isArray(s.cacheUris),
      )
    );
  }
}
