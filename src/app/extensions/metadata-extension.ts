import { BaseExtension, SerializationContext } from './base-extension';
import { computeSceneStatistics } from './scene-utils';

export interface PlatformMetadata {
  version: string;
  author?: string;
  created?: string;
  tags?: string[];
  thumbnail?: string; // URI or asset key
  note?: string;
}

export class MetadataExtension extends BaseExtension<PlatformMetadata> {
  public readonly name = 'EXT_platform_metadata';

  public serialize(
    context: SerializationContext,
    params?: {
      editorVersion?: string;
      user?: string;
      thumbnailUri?: string;
      tags?: string[];
    },
  ): PlatformMetadata {
    const stats = computeSceneStatistics(context.scene);
    return {
      version: params?.editorVersion ?? '1.0',
      author: params?.user,
      created: new Date().toISOString(),
      tags: params?.tags ?? [],
      thumbnail: params?.thumbnailUri,
      note: `meshes=${stats.meshCount};tris=${Math.floor(stats.totalTriangles)}`,
    };
  }

  public override validate(data: PlatformMetadata) {
    return !!data.version;
  }
}
