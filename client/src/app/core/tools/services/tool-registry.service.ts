import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, combineLatest, Observable } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { Mode } from '@core/mode/models/mode.model';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { ModeToolsConfig, Tool, ToolConfig } from '@core/tools';
import { EditModeControllerService } from '../../mode/services/edit-mode-controller.service';

@Injectable({
    providedIn: 'root',
})
export class ToolRegistryService {
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly editModeControllerService = inject(EditModeControllerService, { optional: true });

    private readonly toolConfigs$ = new BehaviorSubject<Map<Mode, ModeToolsConfig>>(new Map());

    private readonly toolActions = new Map<string, () => void | Promise<void>>();

    readonly activeTools$: Observable<Tool[]>;

    constructor() {
        this.activeTools$ = combineLatest([this.modeManagerService.mode$, this.toolConfigs$]).pipe(
            map(([currentMode, configs]) => this.resolveToolsForMode(currentMode, configs)),
            distinctUntilChanged((a, b) => this.areToolArraysEqual(a, b)),
        );
    }

    /**
     * Register tools configuration for a specific mode
     */
    registerModeTools(config: ModeToolsConfig): void {
        const configs = this.toolConfigs$.value;
        configs.set(config.mode, config);
        this.toolConfigs$.next(new Map(configs));
    }

    /**
     * Register multiple mode tool configurations at once
     */
    registerMultipleModeTools(configs: ModeToolsConfig[]): void {
        const currentConfigs = this.toolConfigs$.value;
        configs.forEach((config) => {
            currentConfigs.set(config.mode, config);
        });
        this.toolConfigs$.next(new Map(currentConfigs));
    }

    /**
     * Register a tool action handler
     */
    registerToolAction(toolId: string, action: () => void | Promise<void>): void {
        this.toolActions.set(toolId, action);
    }

    /**
     * Register multiple tool action handlers
     */
    registerToolActions(actions: Record<string, () => void | Promise<void>>): void {
        Object.entries(actions).forEach(([toolId, action]) => {
            this.toolActions.set(toolId, action);
        });
    }

    /**
     * Unregister tools for a specific mode
     */
    unregisterModeTools(mode: Mode): void {
        const configs = this.toolConfigs$.value;
        configs.delete(mode);
        this.toolConfigs$.next(new Map(configs));
    }

    /**
     * Execute a tool action by its ID
     */
    async executeTool(toolId: string): Promise<void> {
        const action = this.toolActions.get(toolId);
        if (!action) {
            console.warn(`ToolRegistry: No action registered for tool "${toolId}"`);
            return;
        }

        try {
            // Clear gizmo when switching tools (if in edit mode)
            if (this.editModeControllerService) {
                this.editModeControllerService.clearGizmo();
            }

            await action();
        } catch (error) {
            console.error(`ToolRegistry: Error executing tool "${toolId}"`, error);
        }
    }

    /**
     * Get tools for a specific mode (includes inherited tools)
     */
    getToolsForMode(mode: Mode): Tool[] {
        const configs = this.toolConfigs$.value;
        return this.resolveToolsForMode(mode, configs);
    }

    /**
     * Resolve tools for a mode, including inheritance
     */
    private resolveToolsForMode(mode: Mode, configs: Map<Mode, ModeToolsConfig>): Tool[] {
        const config = configs.get(mode);
        if (!config) {
            return [];
        }

        const toolsMap = new Map<string, ToolConfig>();

        // First, add inherited tools
        if (config.inheritsFrom) {
            config.inheritsFrom.forEach((inheritedMode) => {
                const inheritedConfig = configs.get(inheritedMode);
                if (inheritedConfig) {
                    inheritedConfig.tools.forEach((tool) => {
                        toolsMap.set(tool.id, tool);
                    });
                }
            });
        }

        // Then, add or override with current mode tools
        config.tools.forEach((tool) => {
            toolsMap.set(tool.id, tool);
        });

        // Convert to Tool objects with actions
        return Array.from(toolsMap.values())
            .map((toolConfig) => this.toTool(toolConfig))
            .sort((a, b) => a.order - b.order);
    }

    private toTool(toolConfig: ToolConfig): Tool {
        return {
            ...toolConfig,
            action:
                this.toolActions.get(toolConfig.id) ||
                ((): void => {
                    console.warn(`No action registered for tool: ${toolConfig.id}`);
                }),
            children: toolConfig.children?.map((child) => this.toTool(child)),
        };
    }

    /**
     * Compare two tool arrays for equality
     */
    private areToolArraysEqual(a: Tool[], b: Tool[]): boolean {
        if (a.length !== b.length) {
            return false;
        }
        return a.every((tool, index) => tool.id === b[index].id && tool.mode === b[index].mode);
    }

    /**
     * Clear all registered tools and actions
     */
    clear(): void {
        this.toolConfigs$.next(new Map());
        this.toolActions.clear();
    }
}
