import { Mode } from '@core/mode/models/mode.model';
import { ToolSurfaceKind } from '@core/tools/types/operation-surface.types';

export type Tool = {
    id: string;
    mode: string;
    title: string;
    iconName: string;
    shortcut?: string;
    order: number;
    surfaces?: ToolSurfaceKind[];
    action: () => void | Promise<void>;
    children?: Tool[];
};

export type ToolConfig = {
    id: string;
    mode: string;
    title: string;
    iconName: string;
    shortcut?: string;
    order: number;
    surfaces?: ToolSurfaceKind[];
    children?: ToolConfig[];
};

export type ModeToolsConfig = {
    mode: Mode;
    tools: ToolConfig[];
    inheritsFrom?: Mode[];
};
