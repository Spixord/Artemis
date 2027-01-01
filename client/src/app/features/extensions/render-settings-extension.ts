import { BaseExtension, SerializationContext } from './base-extension';

export interface RenderSettings {
  engine?: 'path-tracer' | 'raster' | 'hybrid';
  samples?: number;
  exposure?: number;
  colorSpace?: 'srgb' | 'rec2020' | 'aces';
  denoiser?: boolean;
}

export class RenderSettingsExtension extends BaseExtension<RenderSettings> {
  public readonly name = 'EXT_platform_render_settings';

  public serialize(
    context: SerializationContext,
    params?: RenderSettings,
  ): RenderSettings {
    return {
      engine: params?.engine ?? 'raster',
      samples: params?.samples ?? 256,
      exposure: params?.exposure ?? 1.0,
      colorSpace: params?.colorSpace ?? 'srgb',
      denoiser: params?.denoiser ?? true,
    };
  }

  public override validate(data: RenderSettings) {
    return typeof data === 'object';
  }
}
