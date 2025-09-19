import { Type } from '@angular/core';

export interface WorkspaceDef {
  id: string;
  title: string;
  iconName?: string;
  component: Type<any>;
  category: 'main' | 'left' | 'right';
}

export type WorkspaceContainer = 'main' | 'left' | 'right';

export interface WorkspaceRegistry {
  main: WorkspaceDef[];
  left: WorkspaceDef[];
  right: WorkspaceDef[];
}
