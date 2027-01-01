import { InjectionToken } from '@angular/core';
import { ToolSurfaceKind } from '@core/tools/types/operation-surface.types';

export const TOOL_SURFACE = new InjectionToken<ToolSurfaceKind>(
    'TOOL_SURFACE',
    {
        factory: () => 'viewport',
    },
);
