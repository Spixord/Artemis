// Extension registry
import { MetadataExtension } from '@extensions/metadata-extension';
import { HierarchyExtension } from '@extensions/hierarchy-extension';
import { ModifierExtension } from '@extensions/modifier-extension';
import { SimulationCacheExtension } from '@extensions/simulation-cache-extension';
import { RenderSettingsExtension } from '@extensions/render-settings-extension';

export const AVAILABLE_EXTENSIONS = {
  metadata: MetadataExtension,
  hierarchy: HierarchyExtension,
  modifiers: ModifierExtension,
  simulationCache: SimulationCacheExtension,
  renderSettings: RenderSettingsExtension,
} as const;
