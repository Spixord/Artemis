import { Type } from '@angular/core';

export interface WorkspaceDef {
  id: string;
  title: string;
  iconName?: string;
  component: Type<any>;
  category: 'main'; // Keep all workspaces in same category
}

export type WorkspaceContainer = 'main-center' | 'main-left' | 'main-right';

export interface WorkspaceRegistry {
  main: WorkspaceDef[];
}
