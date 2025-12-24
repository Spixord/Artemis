import { Type } from '@angular/core';

export type WorkspaceSize = 'compact' | 'full-width';
export type WorkspacePlacement = 'center-only' | 'sidebars-only' | 'all';

export interface WorkspaceDef {
  id: string;
  title: string;
  iconName?: string;
  component: Type<any>;
  category: 'main';
  size: WorkspaceSize;
  placement: WorkspacePlacement;
}

export type WorkspaceContainer = 'main-center' | 'main-left' | 'main-right';

export interface WorkspaceRegistry {
  main: WorkspaceDef[];
}

export interface WorkspaceTab {
  id: string;
  workspaceId: string;
  title: string;
  isPinned?: boolean;
}

export interface ContainerTabs {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
}
