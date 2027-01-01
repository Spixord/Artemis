import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ModelingSocketColorsService {
  getColorMap(): Map<string, string> {
    return new Map([
      ['Mesh', '#4CAF50'],
      ['Float', '#A0A0A0'],
      ['Int', '#689F38'],
      ['Bool', '#FC7753'],

      ['Vec3', '#1976D2'],
      ['Vec2', '#42A5F5'],
      ['Vec4', '#3F51B5'],

      ['Mat4', '#4A148C'],
    ]);
  }
}
