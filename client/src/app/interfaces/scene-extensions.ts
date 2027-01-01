// Extension registry
import { MetadataExtension } from '@features/extensions/metadata-extension';
import { HierarchyExtension } from '@features/extensions/hierarchy-extension';
import { ModifierExtension } from '@features/extensions/modifier-extension';
import { SimulationCacheExtension } from '@features/extensions/simulation-cache-extension';
import { RenderSettingsExtension } from '@features/extensions/render-settings-extension';

export const AVAILABLE_EXTENSIONS = {
  metadata: MetadataExtension,
  hierarchy: HierarchyExtension,
  modifiers: ModifierExtension,
  simulationCache: SimulationCacheExtension,
  renderSettings: RenderSettingsExtension,
} as const;
