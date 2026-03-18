import { ContextMenuItem } from '@components/context-menu/context-menu.component';
import { inject, Injectable } from '@angular/core';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { DomainContext } from '@core/domains/node-graph/types/domain.types';
import { GraphModelService } from '@core/domains/geometry/services/graph-model.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { RendererService } from '@services/core/renderer.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';

@Injectable({ providedIn: 'root' })
export class CommandRegistryService {
  private readonly modeManagerService = inject(ModeManagerService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly graphModelService = inject(GraphModelService);
  private readonly rendererService = inject(RendererService);
  private readonly graphCoreService = inject(GraphCoreService);

  getAvailableActions(workspace: string): ContextMenuItem[] {
    const ctx: DomainContext = {
      mode: this.modeManagerService.mode,
      workspace,
    };

    if (ctx.workspace === 'viewport') {
      return this.getViewportMenu();
    }

    if (ctx.workspace === 'geometry') {
      return this.getGeometryMenu();
    }

    return [];
  }

  private getGeometryMenu(): ContextMenuItem[] {
    const categories = this.graphModelService.getGeometryCategories();
    return categories.map((cat) => ({
      label: cat.category.name,
      icon: this.getCategoryIcon(cat.category.name),
      submenu: (cat.nodes || []).map((node: any) => ({
        label: node.metadata?.label ?? `node_${node.id}`,
        action: async (): Promise<void> => {
          await this.addGeometryNode(node.id, { x: 100, y: 100 });
        },
      })),
    }));
  }

  private getCategoryIcon(catName: string): string {
    const icons: Record<string, string> = {
      Primitive: 'lucideBox',
      Modifier: 'lucide-wrench',
      Output: 'lucide-log-out',
      Input: 'lucide-log-in',
    };
    return icons[catName] || 'lucide-layers';
  }

  private getViewportMenu(): ContextMenuItem[] {
    const categories = this.graphModelService.getGeometryCategories();
    const primitiveCategory = categories.find((c) => c.category.name === 'Primitive');
    const primitiveSubmenu: ContextMenuItem[] = (primitiveCategory?.nodes ?? []).map((node: any) => ({
      label: node.metadata?.label ?? `node_${node.id}`,
      action: async (): Promise<void> => {
        await this.addGeometryNode(node.id, { x: 200, y: 200 });
      },
    }));

    return [
      {
        label: 'Add',
        submenu: [{ label: 'Primitives', submenu: primitiveSubmenu }],
      },
    ];
  }

  /**
   * Shared path for both viewport and geometry menus
   */
  async addGeometryNode(nodeId: number, position: { x: number; y: number }): Promise<void> {
    this.graphCoreService.initializeGeometryGraph();

    const objectUuid = this.graphCoreService.currentObjectUuid!;

    this.graphModelService.createNodeFromSchemaNumericId(objectUuid, nodeId, position);

    try {
      await this.rendererService.executeGraphForObject(objectUuid, this.sceneFacadeService.scene);
    } catch (e) {
      console.error('[CommandRegistry] executeGraphForObject failed:', e);
    }

    await this.sceneFacadeService.render();
  }
}
