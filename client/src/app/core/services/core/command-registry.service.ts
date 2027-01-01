import { inject, Injectable } from '@angular/core';
import { ContextMenuItem } from '@components/context-menu/context-menu.component';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { DomainContext } from '@core/domains/node-graph/types/domain.types';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';

const CATEGORY_ICONS: Record<string, string> = {
    Primitive: 'lucideBox',
    Selection: 'lucideMousePointer2',
};

@Injectable()
export class CommandRegistryService {
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly graphSessionService = inject(GraphSessionService);
    private readonly tapeExecutorService = inject(TapeExecutorService);
    private readonly objectSelectionService = inject(ObjectSelectionService);

    getAvailableActions(workspace: string, position?: { x: number; y: number }): ContextMenuItem[] {
        const ctx: DomainContext = {
            mode: this.modeManagerService.mode,
            workspace,
        };

        switch (ctx.workspace) {
            case 'viewport':
                return this.buildViewportMenu(position);

            case 'node-graph':
                return this.buildNodeGraphMenu(position);

            default:
                return [];
        }
    }

    async addNode(nodeDefId: number, position: { x: number; y: number }): Promise<void> {
        const session = this.graphSessionService;

        if (!session.currentObjectUuid()) {
            console.warn(`[CommandRegistry] Cannot add node: no active graph for domain "${session.currentDomain()}"`);
            return;
        }

        session.createNode(nodeDefId, position);

        await this.tapeExecutorService.execute('topology');
        await this.sceneFacadeService.render();
    }

    private buildNodeGraphMenu(position?: { x: number; y: number }): ContextMenuItem[] {
        const domain = this.graphSessionService.currentDomain();

        const categories = this.graphCoreService.getDomainCategories(domain);

        return categories.map((category) => ({
            label: category.category.name,
            icon: this.categoryIcon(category.category.name),
            submenu: (category.nodes ?? []).map((node) => ({
                label: node.metadata?.label ?? `node_${node.id}`,

                action: async (): Promise<void> => {
                    await this.addNode(node.id, position ?? { x: 0, y: 0 });
                },
            })),
        }));
    }

    private buildViewportMenu(position?: { x: number; y: number }): ContextMenuItem[] {
        const categories = this.graphCoreService.getDomainCategories('Geometry');

        const primitiveCategory = categories.find((category) => category.category.name === 'Primitive');

        const primitiveSubmenu: ContextMenuItem[] = (primitiveCategory?.nodes ?? []).map((node) => ({
            label: node.metadata?.label ?? `node_${node.id}`,

            action: async (): Promise<void> => {
                await this.addViewportGeometryNode(
                    node.id,
                    position ?? {
                        x: 0,
                        y: 0,
                    },
                );
            },
        }));

        return [
            {
                label: 'Add',
                submenu: [
                    {
                        label: 'Primitives',
                        submenu: primitiveSubmenu,
                    },
                ],
            },
        ];
    }

    private async addViewportGeometryNode(nodeDefId: number, position: { x: number; y: number }): Promise<void> {
        const node = this.graphCoreService.createNode('Geometry', nodeDefId, position, undefined, 'object');

        this.graphCoreService.addNodeToGraph('Geometry', this.graphCoreService.GLOBAL_GEOMETRY_ID, node);

        await this.tapeExecutorService.execute('topology', 'viewport');

        await this.sceneFacadeService.render();
    }

    private categoryIcon(name: string): string {
        return CATEGORY_ICONS[name] ?? 'lucide-layers';
    }
}
