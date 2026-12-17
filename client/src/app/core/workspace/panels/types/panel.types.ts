export type PanelSide = 'left' | 'right' | 'top' | 'bottom';

export const PANEL_IDS = {
    viewport: {
        toolShelf: 'viewport.tool-shelf',
        settings: 'viewport.settings',
    },
    nodeGraph: {
        toolShelf: 'node-graph.tool-shelf',
    },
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
