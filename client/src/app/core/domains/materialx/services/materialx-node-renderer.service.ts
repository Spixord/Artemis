import { inject, Injectable } from '@angular/core';
import { HeaderAction, INodeRenderer, Node } from '@core/domains/node-graph/types/node-graph.types';
import { GraphModelService } from './graph-model.service';
import { ShaderNodeComponent } from '@core/domains/materialx/components/materialx-node-editor/material-node/shader-node.component';

@Injectable()
export class MaterialXNodeRendererService implements INodeRenderer {
    renderNodeHeader(node: Node): any {
        return null;
    }

    renderNodeBody(node: Node): any {
        return null;
    }

    getNodeCSSClasses(node: Node): string {
        return node.category === 'material' ? 'materialx-material-node' : '';
    }

    getHeaderActions(node: Node): HeaderAction[] {
        if (node.category !== 'material') {
            return [];
        }

        return [
            {
                id: 'toggle-material',
                label: 'Toggle',
                title: 'Toggle material active',
                handler: (currentNode): void => {
                    // Handled by parent component via customAction output
                },
            },
        ];
    }

    getNodeComponent(category: string): any {
        return ShaderNodeComponent;
    }
}
