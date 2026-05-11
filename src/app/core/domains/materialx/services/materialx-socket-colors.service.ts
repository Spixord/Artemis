import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MaterialXSocketColorsService {
  getColorMap(): Map<string, string> {
    return new Map([
      // Scalars
      ['boolean', '#FC7753'],
      ['integer', '#689F38'],
      ['float', '#A0A0A0'],
      // Colors
      ['color3', '#FFC107'],
      ['color4', '#FF9800'],
      // Vectors
      ['vector2', '#42A5F5'],
      ['vector3', '#1976D2'],
      ['vector4', '#3F51B5'],
      // Matrices
      ['matrix33', '#7B1FA2'],
      ['matrix44', '#4A148C'],
      // Strings
      ['string', '#00ACC1'],
      ['filename', '#0097A7'],
      // Shaders
      ['BSDF', '#E91E63'],
      ['EDF', '#FF5722'],
      ['surfaceshader', '#4CAF50'],
      ['material', '#F44336'],
    ]);
  }
}
