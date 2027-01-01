import type * as THREE from 'three/webgpu';
import type { NodeGraphDomain } from '@core/domains/node-graph/types/node-graph.types';

export type ToolSurfaceKind = 'viewport' | 'node-graph';

export type ScreenPoint = {
    x: number;
    y: number;
};

export type ScreenSize = {
    width: number;
    height: number;
};

export type OperationSurfaceBase = {
    kind: ToolSurfaceKind;
    id: string;
    element: HTMLElement;
    overlayRoot: HTMLElement;

    /** Pointer coordinates relative to the surface, in CSS pixels. */
    getLocalPoint(clientX: number, clientY: number): ScreenPoint;

    /** Surface dimensions in CSS pixels, not backing-store pixels. */
    getSize(): ScreenSize;

    render(): Promise<void>;

    /** Enables or disables surface navigation while an operation is active. */
    setInteractionEnabled(enabled: boolean): void;
};

export type ViewportOperationSurface = OperationSurfaceBase & {
    kind: 'viewport';
    element: HTMLCanvasElement;
    canvas: HTMLCanvasElement;
    viewportId: number;
    scene: THREE.Scene;
    camera: THREE.Camera;
};

export type NodeGraphOperationSurface = OperationSurfaceBase & {
    kind: 'node-graph';
    element: HTMLElement;
    container: HTMLElement;
    domain: NodeGraphDomain;
    graphKey: string;
};

export type ToolOperationSurface =
    | ViewportOperationSurface
    | NodeGraphOperationSurface;
