import { Injectable } from '@angular/core';
import { IInputControlRenderer } from '@core/domains/node-graph/types/node-graph.types';
import { DraggableNumberInputComponent } from '@shared/components/draggable-number-input/draggable-number-input.component';
import { ColorInputComponent } from '@core/domains/materialx/components/materialx-node-editor/material-node/color-input/color-input.component';
import { VectorInputComponent } from '@core/domains/materialx/components/materialx-node-editor/material-node/vector-input/vector-input.component';

@Injectable({ providedIn: 'root' })
export class MaterialXInputRenderersService {
    getRenderers(): Map<string, IInputControlRenderer> {
        return new Map([
            [
                'float',
                {
                    canHandle: (type: string) => type === 'float',
                    getComponent: () => DraggableNumberInputComponent,
                    getDefaultValue: () => 0,
                },
            ],
            [
                'integer',
                {
                    canHandle: (type: string) => type === 'integer',
                    getComponent: () => DraggableNumberInputComponent,
                    getDefaultValue: () => 0,
                },
            ],
            [
                'color3',
                {
                    canHandle: (type: string) => type === 'color3',
                    getComponent: () => ColorInputComponent,
                    getDefaultValue: () => [1, 1, 1],
                },
            ],
            [
                'color4',
                {
                    canHandle: (type: string) => type === 'color4',
                    getComponent: () => ColorInputComponent,
                    getDefaultValue: () => [1, 1, 1, 1],
                },
            ],
            [
                'vector3',
                {
                    canHandle: (type: string) => type === 'vector3',
                    getComponent: () => VectorInputComponent,
                    getDefaultValue: () => [0, 0, 0],
                },
            ],
        ]);
    }
}
