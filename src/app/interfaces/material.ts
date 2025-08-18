import * as THREE from 'three';

export interface MaterialCacheEntry {
  material: THREE.Material;
  lastUsed: number;
  refCount: number;
}

export interface MaterialProperty {
  label: string;
  key: string;
  type: 'color' | 'number' | 'boolean' | 'texture';
  min?: number;
  max?: number;
  step?: number;
  value?: any;
}
