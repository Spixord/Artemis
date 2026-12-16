import { Mode } from '@core/mode/models/mode.model';
import { ToolSurfaceKind } from '@core/tools/types/operation-surface.types';

import type { TooltipContent, TooltipMedia } from '@shared/components/tooltip/tooltip.types';

export type ToolConfig = {
    id: string;
    title: string;
    description?: string;
    media?: TooltipMedia;
    iconName: string;
    order: number;
    surfaces?: ToolSurfaceKind[];
    children?: ToolConfig[];
};

export type Tool = Omit<ToolConfig, 'children'> & {
    /** Raw chord from the bindings of this tool's surface, e.g. "ctrl+r". */
    shortcut?: string;
    tooltip: TooltipContent;
    children?: Tool[];
};

export type ModeToolsConfig = {
    mode: Mode;
    tools: ToolConfig[];
    inheritsFrom?: Mode[];
};
