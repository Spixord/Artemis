import { Mode } from '@core/mode/models/mode.model';

export interface Tool {
  id: string;
  mode: string;
  title: string;
  iconName: string;
  shortcut?: string;
  order: number;
  action: () => void | Promise<void>;
}

export interface ToolConfig {
  id: string;
  mode: string;
  title: string;
  iconName: string;
  shortcut?: string;
  order: number;
}

export interface ModeToolsConfig {
  mode: Mode;
  tools: ToolConfig[];
  inheritsFrom?: Mode[];
}
