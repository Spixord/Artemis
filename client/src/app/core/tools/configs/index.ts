export * from './object-mode-tools.config';
export * from './edit-mode-tools.config';

import {
  EDIT_MODE_TOOLS,
  ModeToolsConfig,
  OBJECT_MODE_TOOLS,
} from '@core/tools';

/**
 * Central registry of all mode tool configurations
 * Add new mode configurations here as your application grows
 */
export const ALL_MODE_TOOLS: ModeToolsConfig[] = [
  OBJECT_MODE_TOOLS,
  EDIT_MODE_TOOLS,
];
