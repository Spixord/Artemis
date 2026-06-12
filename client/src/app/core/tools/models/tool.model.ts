import { Mode } from '@core/mode/models/mode.model';

export type Tool = {
    id: string;
    mode: string;
    title: string;
    iconName: string;
    shortcut?: string;
    order: number;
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
    children?: ToolConfig[];
};

export type ModeToolsConfig = {
    mode: Mode;
    tools: ToolConfig[];
    inheritsFrom?: Mode[];
};
