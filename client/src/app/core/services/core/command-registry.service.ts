import { inject, Injectable } from '@angular/core';
import { ContextMenuItem } from '@components/context-menu/context-menu.component';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { DomainContext } from '@core/domains/node-graph/types/domain.types';
import { NodeGraphType } from '@core/domains/node-graph/types/node-graph.types';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';

const CATEGORY_ICONS: Record<string, string> = {
    Primitive: 'lucideBox',
    Selection: 'lucideMousePointer2',
};

type NodeCreationContext = {
    domain: NodeGraphType;
    nodeId: number;
    position: { x: number; y: number };
};

@Injectable({ providedIn: 'root' })
export class CommandRegistryService {
    private readonly modeManagerService = inject(ModeManagerService);
    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly tapeExecutorService = inject(TapeExecutorService);
    private readonly domainRegistryService = inject(DomainRegistryService);

    getAvailableActions(workspace: string, position?: { x: number; y: number }): ContextMenuItem[] {
        const ctx: DomainContext = {
            mode: this.modeManagerService.mode,
            workspace,
        };

        switch (ctx.workspace) {
            case 'viewport':
                return this.buildViewportMenu(position);
            case 'node-graph':
                return this.buildNodeGraphMenu(this.domainRegistryService.currentDomain(), position);
            default:
                return [];
        }
    }

    async addNode(ctx: NodeCreationContext): Promise<void> {
        const objectUuid = this.resolveObjectUuid(ctx.domain);
        if (!objectUuid) {
            console.warn(`[CommandRegistry] Cannot resolve objectUuid for domain "${ctx.domain}"`);
            return;
        }

        const node = this.graphCoreService.createGeometryNode(ctx.nodeId, ctx.position);
        this.tapeExecutorService.setDisplayNode(node.nodeId);
        await this.tapeExecutorService.execute('topology');
        await this.sceneFacadeService.render();
    }

    private buildNodeGraphMenu(domain: NodeGraphType, position?: { x: number; y: number }): ContextMenuItem[] {
        const categories = this.graphCoreService.getDomainCategories(domain);

        return categories.map((cat) => ({
            label: cat.category.name,
            icon: this.categoryIcon(cat.category.name),
            submenu: (cat.nodes ?? []).map((node: any) => ({
                label: node.metadata?.label ?? `node_${node.id}`,
                action: async (): Promise<void> => {
                    await this.addNode({
                        domain,
                        nodeId: node.id,
                        position: position ?? { x: 0, y: 0 },
                    });
                },
            })),
        }));
    }

    private buildViewportMenu(position?: { x: number; y: number }): ContextMenuItem[] {
        const categories = this.graphCoreService.getDomainCategories('Geometry');
        const primitiveCategory = categories.find((c) => c.category.name === 'Primitive');

        const primitiveSubmenu: ContextMenuItem[] = (primitiveCategory?.nodes ?? []).map((node: any) => ({
            label: node.metadata?.label ?? `node_${node.id}`,
            action: async (): Promise<void> => {
                await this.addNode({
                    domain: 'Geometry',
                    nodeId: node.id,
                    position: position ?? { x: 0, y: 0 },
                });
            },
        }));

        return [
            {
                label: 'Add',
                submenu: [{ label: 'Primitives', submenu: primitiveSubmenu }],
            },
        ];
    }

    private resolveObjectUuid(domain: NodeGraphType): string | null {
        switch (domain) {
            case 'Modeling': {
                const uuid = this.graphCoreService.currentObjectUuid;
                if (!uuid) {
                    console.warn('[CommandRegistry] Modeling domain: no currentObjectUuid');
                }
                return uuid ?? null;
            }

            case 'Geometry':
            default: {
                // Ensures the global geometry graph exists before we try to add to it.
                this.graphCoreService.initializeGeometryGraph();
                return this.graphCoreService.currentObjectUuid ?? null;
            }
        }
    }

    private categoryIcon(name: string): string {
        return CATEGORY_ICONS[name] ?? 'lucide-layers';
    }
}
