import { Mode } from '@core/mode/models/mode.model';
import { ModeToolsConfig } from '@core/tools';

export const EDIT_MODE_TOOLS: ModeToolsConfig = {
  mode: Mode.EDIT,
  inheritsFrom: [Mode.OBJECT],
  tools: [
    // Additional tools specific to Edit mode
    {
      id: 'extrude',
      mode: 'extrude',
      title: 'Extrude (E)',
      iconName: 'lucideBox',
      shortcut: 'E',
      order: 50,
    },
    {
      id: 'inset',
      mode: 'inset',
      title: 'Inset (I)',
      iconName: 'lucideSquareDashedBottom',
      shortcut: 'I',
      order: 60,
    },
    {
      id: 'bevel',
      mode: 'bevel',
      title: 'Bevel (B)',
      iconName: 'lucideCornerDownRight',
      shortcut: 'B',
      order: 70,
    },
    {
      id: 'loop-cut',
      mode: 'loopCut',
      title: 'Loop Cut (Ctrl+R)',
      iconName: 'lucideSlice',
      shortcut: 'Ctrl+R',
      order: 80,
    },
    {
      id: 'knife',
      mode: 'knife',
      title: 'Knife (K)',
      iconName: 'lucideScissors',
      shortcut: 'K',
      order: 90,
    },
  ],
};
