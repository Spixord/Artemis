export type PanelSide = 'left' | 'right' | 'top' | 'bottom';

export const PANEL_IDS = {
    viewportSidebar: 'viewportSideBar',
    sideBar: { left: 'leftSideBar', right: 'rightSideBar' },
    workspace: {
        nodeEditor: {
            editor: 'nodeEditor',
            dock: 'nodeEditorDock',
            sideBar: 'nodeEditorSideBar',
            showShaderBall: 'nodeEditorShaderBall',
            showHDRI: 'nodeEditorHDRI',
        },
    },
} as const;
