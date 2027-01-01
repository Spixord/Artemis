import { Type } from '@angular/core';
import { EditorLayoutComponent } from '@core/layouts/editor-layout/editor-layout.component';
import { RenderLayoutComponent } from '@core/layouts/render-layout/render-layout.component';
import { ImportWizardComponent } from '@components/import-wizard/import-wizard.component';

export type WorkspaceSize = 'compact' | 'full-width';
export type WorkspaceContainer = 'main-center' | 'main-left' | 'main-right';
export type WorkspacePlacement = 'center-only' | 'sidebars-only' | 'all';

export type ContainerSettings = {
    id: WorkspaceContainer;
    visible: boolean;
    width: number;
    minWidth: number;
    maxWidth: number;
    isResizable: boolean;
};

export type LayoutConfig = {
    id: string;
    label: string;
    component: Type<EditorLayoutComponent | RenderLayoutComponent | ImportWizardComponent>;
    containers: Record<WorkspaceContainer, ContainerSettings>;
};

export type WorkspaceDef = {
    id: string;
    title: string;
    iconName?: string;
    component: Type<any>;
    category: 'main';
    size: WorkspaceSize;
    placement: WorkspacePlacement;
};

export type WorkspaceTab = {
    id: string;
    workspaceId: string;
    title: string;
    isPinned?: boolean;
    viewportId?: number;
    /**
     * Changes whenever the tab is repurposed.
     * Prevents jobs belonging to its previous workspace from committing into its new workspace.
     */
    generation?: number;
};

export type ContainerTabs = {
    tabs: WorkspaceTab[];
    activeTabId: string | null;
};

export const DEFAULT_LAYOUT_CONFIGS: Record<string, LayoutConfig> = {
    editor: {
        id: 'editor',
        label: 'Editor',
        component: EditorLayoutComponent,
        containers: {
            'main-left': {
                id: 'main-left',
                visible: false,
                width: 300,
                minWidth: 220,
                maxWidth: 500,
                isResizable: true,
            },
            'main-center': {
                id: 'main-center',
                visible: true,
                width: -1, // Fluid
                minWidth: 400,
                maxWidth: -1,
                isResizable: false,
            },
            'main-right': {
                id: 'main-right',
                visible: true,
                width: 350,
                minWidth: 280,
                maxWidth: 600,
                isResizable: true,
            },
        },
    },
    render: {
        id: 'render',
        label: 'Render',
        component: RenderLayoutComponent,
        containers: {
            'main-left': {
                id: 'main-left',
                visible: false, // Hidden by default in Render config
                width: 300,
                minWidth: 220,
                maxWidth: 500,
                isResizable: true,
            },
            'main-center': {
                id: 'main-center',
                visible: true,
                width: -1,
                minWidth: 400,
                maxWidth: -1,
                isResizable: false,
            },
            'main-right': {
                id: 'main-right',
                visible: true,
                width: 450,
                minWidth: 300,
                maxWidth: 800,
                isResizable: true,
            },
        },
    },
    'import-wizard': {
        id: 'import-wizard',
        label: 'Import Wizard',
        component: ImportWizardComponent,
        containers: {
            'main-left': {
                id: 'main-left',
                visible: true,
                width: 320,
                minWidth: 320,
                maxWidth: 700,
                isResizable: true,
            },
            'main-center': {
                id: 'main-center',
                visible: true,
                width: -1,
                minWidth: 400,
                maxWidth: -1,
                isResizable: false,
            },
            'main-right': {
                id: 'main-right',
                visible: true,
                width: 360,
                minWidth: 280,
                maxWidth: 620,
                isResizable: true,
            },
        },
    },
};
