export interface EnvironmentMapConfig extends EditMapConfig {
  intensity: number;
  backgroundIntensity: number;
  backgroundRotation: number;
  showBackground: boolean;
}

export interface EditMapConfig {
  strength: number;
  worldOpacity: number;
  blur: number;
  rotation: number;
}

export interface EnvironmentProperty {
  label: string;
  key: string;
  type: 'number' | 'boolean';
  min?: number;
  max?: number;
  step?: number;
  value?: any;
}
