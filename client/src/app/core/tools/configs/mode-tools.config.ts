import { Mode } from '@core/mode/models/mode.model';
import { ModeToolsConfig } from '@core/tools/models/tool.model';

export const OBJECT_MODE_TOOLS: ModeToolsConfig = {
    mode: Mode.OBJECT,
    tools: [
        {
            id: 'cursor',
            title: 'Select',
            description: 'Click to select objects.',
            iconName: 'lucideMousePointer2',
            order: 10,
            surfaces: ['viewport', 'node-graph'],
            children: [
                {
                    id: 'box-select',
                    title: 'Box Select',
                    description: 'Drag a rectangle to select everything inside it.',
                    iconName: 'lucideSquareDashed',
                    order: 11,
                    surfaces: ['viewport', 'node-graph'],
                },
            ],
        },
        { id: 'translate', title: 'Move', description: 'Move the selection.', iconName: 'lucideMove', order: 20 },
        { id: 'rotate', title: 'Rotate', description: 'Rotate the selection.', iconName: 'lucideRotateCw', order: 30 },
        { id: 'scale', title: 'Scale', description: 'Scale the selection.', iconName: 'lucideScale3d', order: 40 },
    ],
};

export const EDIT_MODE_TOOLS: ModeToolsConfig = {
    mode: Mode.EDIT,
    inheritsFrom: [Mode.OBJECT],
    tools: [
        {
            id: 'extrude',
            title: 'Extrude',
            description: 'Pull the selected faces out along their normals.',
            iconName: 'lucideBox',
            order: 50,
        },
        {
            id: 'loop-cut',
            title: 'Loop Cut',
            description: 'Insert an edge loop across a ring of faces.',
            iconName: 'lucideSlice',
            order: 80,
        },
        {
            id: 'knife',
            title: 'Knife',
            description: 'Cut new edges into the mesh.',
            iconName: 'lucideScissors',
            order: 90,
        },
    ],
};

export const ALL_MODE_TOOLS: ModeToolsConfig[] = [OBJECT_MODE_TOOLS, EDIT_MODE_TOOLS];
