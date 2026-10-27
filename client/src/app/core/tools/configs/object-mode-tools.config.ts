import { Mode } from '@core/mode/models/mode.model';
import { ModeToolsConfig } from '@core/tools';

export const OBJECT_MODE_TOOLS: ModeToolsConfig = {
    mode: Mode.OBJECT,
    tools: [
        {
            id: 'cursor',
            mode: 'cursor',
            title: 'Select (Q)',
            iconName: 'lucideMousePointer2',
            shortcut: 'Q',
            order: 10,
            surfaces: ['viewport', 'node-graph'],
            children: [
                {
                    id: 'box-select',
                    mode: 'box-select',
                    title: 'Box Select (B)',
                    iconName: 'lucideSquareDashed',
                    shortcut: 'B',
                    order: 11,
                    surfaces: ['viewport', 'node-graph'],
                },
            ],
        },
        {
            id: 'translate',
            mode: 'translate',
            title: 'Move (G)',
            iconName: 'lucideMove',
            shortcut: 'G',
            order: 20,
        },
        {
            id: 'rotate',
            mode: 'rotate',
            title: 'Rotate (R)',
            iconName: 'lucideRotateCw',
            shortcut: 'R',
            order: 30,
        },
        {
            id: 'scale',
            mode: 'scale',
            title: 'Scale (S)',
            iconName: 'lucideScale3d',
            shortcut: 'S',
            order: 40,
        },
    ],
};
