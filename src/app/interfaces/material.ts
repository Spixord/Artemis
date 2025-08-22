// interfaces/material.ts (updated)
import * as THREE from 'three';

export interface MaterialProperty {
  label: string;
  key: string;
  type: 'color' | 'number' | 'boolean' | 'texture' | 'enum';
  value: any;
  min?: number;
  max?: number;
  step?: number;
  readonly?: boolean;
  options?: string[]; // For enum types
  category?: 'base' | 'standard' | 'advanced';
}

export interface MaterialCacheEntry {
  material: THREE.Material;
  lastUsed: number;
  refCount: number;
}

export interface MaterialPropertyGroup {
  name: string;
  properties: MaterialProperty[];
  collapsible?: boolean;
  collapsed?: boolean;
}
