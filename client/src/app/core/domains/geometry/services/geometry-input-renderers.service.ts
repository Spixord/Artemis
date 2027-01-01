import { Injectable } from '@angular/core';
import { IInputControlRenderer } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class GeometryInputRenderersService {
  getRenderers(): Map<string, IInputControlRenderer> {
    return new Map([
      [
        'Float',
        {
          canHandle: (type: string) => type === 'Float',
          getComponent: () => null,
          getDefaultValue: () => 1.0,
        },
      ],
      [
        'Int',
        {
          canHandle: (type: string) => type === 'Int',
          getComponent: () => null,
          getDefaultValue: () => 1,
        },
      ],
      [
        'Bool',
        {
          canHandle: (type: string) => type === 'Bool',
          getComponent: () => null,
          getDefaultValue: () => false,
        },
      ],
      [
        'Vec3',
        {
          canHandle: (type: string) => type === 'Vec3',
          getComponent: () => null,
          getDefaultValue: () => [0, 0, 0],
        },
      ],
      [
        'Vec2',
        {
          canHandle: (type: string) => type === 'Vec2',
          getComponent: () => null,
          getDefaultValue: () => [0, 0],
        },
      ],
      [
        'Vec4',
        {
          canHandle: (type: string) => type === 'Vec4',
          getComponent: () => null,
          getDefaultValue: () => [0, 0, 0, 0],
        },
      ],
    ]);
  }
}
