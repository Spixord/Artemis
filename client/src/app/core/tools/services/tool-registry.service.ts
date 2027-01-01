import { inject, Injectable, signal, Signal } from '@angular/core';
import { BehaviorSubject, combineLatest, Observable } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { Mode } from '@core/mode/models/mode.model';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { ModeToolsConfig, Tool, ToolConfig } from '@core/tools';
import { EditModeControllerService } from '../../mode/services/edit-mode-controller.service';
import { ToolOperationSessionService } from '@core/tools/services/tool-operation-session.service';
import { TOOL_SURFACE } from '@core/tools/types/tool-surface.token';
import { ToolShortcutService } from '@core/tools/shortcuts/services/tool-shortcut.service';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';

@Injectable()
export class ToolRegistryService {
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly editModeControllerService = inject(EditModeControllerService, { optional: true });
    private readonly toolOperationSessionService = inject(ToolOperationSessionService);
    private readonly toolShortcutService = inject(ToolShortcutService);

    private readonly toolConfigs$ = new BehaviorSubject<Map<Mode, ModeToolsConfig>>(new Map());
    private readonly toolActions = new Map<string, () => void | Promise<void>>();
    private readonly shortcutActions = new Map<string, () => void | Promise<void>>();

    readonly activeTools$: Observable<Tool[]>;
    readonly activeToolId = signal('cursor');
    readonly activeTools: Signal<Tool[]>;

    private readonly toolSurface = inject(TOOL_SURFACE);

    constructor() {
        this.activeTools$ = combineLatest([
            this.modeManagerService.mode$,
            this.toolConfigs$,
            toObservable(this.toolShortcutService.overrides), // re-resolve when user bindings load
        ]).pipe(
            map(([mode, configs]) => this.resolveToolsForMode(mode, configs)),
            distinctUntilChanged((a, b) => this.areToolArraysEqual(a, b)),
        );
        this.activeTools = toSignal(this.activeTools$, { initialValue: [] });
    }

    registerMultipleModeTools(configs: ModeToolsConfig[]): void {
        const currentConfigs = this.toolConfigs$.value;
        configs.forEach((config) => {
            currentConfigs.set(config.mode, config);
        });
        this.toolConfigs$.next(new Map(currentConfigs));
    }

    registerToolAction(toolId: string, action: () => void | Promise<void>): void {
        this.toolActions.set(toolId, action);
    }

    registerToolActions(actions: Record<string, () => void | Promise<void>>): void {
        Object.entries(actions).forEach(([toolId, action]) => {
            this.toolActions.set(toolId, action);
        });
    }

    registerShortcutAction(id: string, action: () => void | Promise<void>): void {
        this.shortcutActions.set(id, action);
    }

    hasShortcutAction(id: string): boolean {
        return this.shortcutActions.has(id);
    }

    async runShortcutAction(id: string): Promise<void> {
        try {
            await this.shortcutActions.get(id)?.();
        } catch (error) {
            console.error(`ToolRegistry: Error running action "${id}"`, error);
        }
    }

    unregisterModeTools(mode: Mode): void {
        const configs = this.toolConfigs$.value;
        configs.delete(mode);
        this.toolConfigs$.next(new Map(configs));
    }

    async executeTool(toolId: string): Promise<void> {
        const action = this.toolActions.get(toolId);
        if (!action) {
            console.warn(`ToolRegistry: No action registered for tool "${toolId}"`);
            return;
        }

        try {
            this.toolOperationSessionService.cancelActive();
            this.editModeControllerService?.clearGizmo();
            this.activeToolId.set(toolId);
            await action();
        } catch (error) {
            console.error(`ToolRegistry: Error executing tool "${toolId}"`, error);
        }
    }

    getToolsForMode(mode: Mode): Tool[] {
        const configs = this.toolConfigs$.value;
        return this.resolveToolsForMode(mode, configs);
    }

    private resolveToolsForMode(mode: Mode, configs: Map<Mode, ModeToolsConfig>): Tool[] {
        const config = configs.get(mode);
        if (!config) {
            return [];
        }

        const toolsMap = new Map<string, ToolConfig>();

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

        config.tools.forEach((tool) => {
            toolsMap.set(tool.id, tool);
        });

        return Array.from(toolsMap.values())
            .map((tool) => this.filterToolForSurface(tool))
            .filter((tool): tool is ToolConfig => tool !== null)
            .map((toolConfig) => this.toTool(toolConfig))
            .sort((a, b) => a.order - b.order);
    }

    /** True if the tool exists in the current mode on this surface (children included). */
    hasTool(toolId: string): boolean {
        return this.activeTools().some((t) => t.id === toolId || !!t.children?.some((c) => c.id === toolId));
    }

    private toTool(config: ToolConfig): Tool {
        const shortcut = this.toolShortcutService.chordFor(this.toolSurface, config.id);
        return {
            ...config,
            shortcut,
            tooltip: { title: config.title, description: config.description, media: config.media, shortcut },
            children: config.children?.map((child) => this.toTool(child)),
        };
    }

    private filterToolForSurface(config: ToolConfig): ToolConfig | null {
        const surfaces = config.surfaces ?? ['viewport'];
        if (!surfaces.includes(this.toolSurface)) {
            return null;
        }

        const children = (config.children ?? [])
            .map((child) => this.filterToolForSurface(child))
            .filter((child): child is ToolConfig => child !== null);

        return {
            ...config,
            ...(config.children ? { children } : {}),
        };
    }

    private areToolArraysEqual(a: Tool[], b: Tool[]): boolean {
        return a.length === b.length && a.every((t, i) => t.id === b[i].id && t.shortcut === b[i].shortcut);
    }

    clear(): void {
        this.toolConfigs$.next(new Map());
        this.toolActions.clear();
        this.shortcutActions.clear();
    }
}
