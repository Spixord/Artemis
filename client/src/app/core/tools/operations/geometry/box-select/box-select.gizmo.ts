import * as THREE from 'three/webgpu';
import { color, float, Fn, positionLocal, vec4 } from 'three/tsl';
import { GizmoUpdateContext, IGizmo } from '@core/tools/types/gizmo.types';
import { ToolOperationSurface } from '@core/tools/types/operation-surface.types';

const screenSpaceVertex = Fn(() => {
    return vec4(positionLocal.x, positionLocal.y, float(0), float(1));
})();

type BoxSelectStyle = {
    colorHex: number;
    rgb: string;
    borderOpacity: number;
    fillOpacity: number;
    borderWidth: number;
};

function readBoxSelectStyle(): BoxSelectStyle {
    const styles = getComputedStyle(document.documentElement);

    const rawColor = styles.getPropertyValue('--ui-marquee-color').trim();

    // The shared color token is intentionally a six-digit hex value.
    const match = /^#([0-9a-f]{6})$/i.exec(rawColor);
    const colorHex = match ? Number.parseInt(match[1], 16) : 0xd4d4d4;

    const readNumber = (name: string, fallback: number): number => {
        const value = Number.parseFloat(styles.getPropertyValue(name));

        return Number.isFinite(value) ? value : fallback;
    };

    // eslint-disable-next-line no-bitwise
    const r = (colorHex >> 16) & 0xff;
    // eslint-disable-next-line no-bitwise
    const g = (colorHex >> 8) & 0xff;
    // eslint-disable-next-line no-bitwise
    const b = colorHex & 0xff;

    return {
        colorHex,
        rgb: `${r}, ${g}, ${b}`,
        borderOpacity: readNumber('--ui-marquee-border-opacity', 0.9),
        fillOpacity: readNumber('--ui-marquee-fill-opacity', 0.08),
        borderWidth: readNumber('--ui-marquee-border-width', 1),
    };
}

export class BoxSelectGizmo implements IGizmo {
    private readonly group: THREE.Group;
    private readonly border: THREE.LineSegments;
    private readonly fill: THREE.Mesh;
    private readonly borderPositions: Float32Array;
    private readonly fillPositions: Float32Array;

    private mountedSurface: ToolOperationSurface | null = null;
    private overlayElement: HTMLDivElement | null = null;

    constructor() {
        this.group = new THREE.Group();
        this.group.frustumCulled = false;
        this.group.renderOrder = 9999;

        this.borderPositions = new Float32Array(24);
        const borderGeo = new THREE.BufferGeometry();
        borderGeo.setAttribute('position', new THREE.BufferAttribute(this.borderPositions, 3));

        const borderMaterial = new THREE.LineBasicNodeMaterial();
        borderMaterial.transparent = true;
        borderMaterial.depthTest = false;
        borderMaterial.depthWrite = false;
        borderMaterial.toneMapped = false;
        borderMaterial.vertexNode = screenSpaceVertex;

        this.border = new THREE.LineSegments(borderGeo, borderMaterial);
        this.border.frustumCulled = false;
        this.border.renderOrder = 9999;

        this.fillPositions = new Float32Array(18);
        const fillGeo = new THREE.BufferGeometry();
        fillGeo.setAttribute('position', new THREE.BufferAttribute(this.fillPositions, 3));

        const fillMaterial = new THREE.MeshBasicNodeMaterial();
        fillMaterial.transparent = true;
        fillMaterial.depthTest = false;
        fillMaterial.depthWrite = false;
        fillMaterial.toneMapped = false;
        fillMaterial.side = THREE.DoubleSide;
        fillMaterial.vertexNode = screenSpaceVertex;

        this.fill = new THREE.Mesh(fillGeo, fillMaterial);
        this.fill.frustumCulled = false;
        this.fill.renderOrder = 9998;

        this.group.add(this.fill, this.border);
    }

    update(context: GizmoUpdateContext): void {
        if (context.kind !== 'screen-rect') {
            return;
        }

        const left = Math.min(context.x0, context.x1);
        const top = Math.min(context.y0, context.y1);
        const width = Math.abs(context.x1 - context.x0);
        const height = Math.abs(context.y1 - context.y0);

        if (this.overlayElement) {
            Object.assign(this.overlayElement.style, {
                display: 'block',
                left: `${left}px`,
                top: `${top}px`,
                width: `${width}px`,
                height: `${height}px`,
            });
            return;
        }

        const ndcX = (px: number): number => (px / context.canvasWidth) * 2 - 1;
        const ndcY = (py: number): number => 1 - (py / context.canvasHeight) * 2;

        const lx = ndcX(context.x0);
        const ly = ndcY(context.y0);
        const rx = ndcX(context.x1);
        const ry = ndcY(context.y1);

        const b = this.borderPositions;
        b[0] = lx;
        b[1] = ly;
        b[2] = 0;
        b[3] = rx;
        b[4] = ly;
        b[5] = 0;

        b[6] = rx;
        b[7] = ly;
        b[8] = 0;
        b[9] = rx;
        b[10] = ry;
        b[11] = 0;

        b[12] = rx;
        b[13] = ry;
        b[14] = 0;
        b[15] = lx;
        b[16] = ry;
        b[17] = 0;

        b[18] = lx;
        b[19] = ry;
        b[20] = 0;
        b[21] = lx;
        b[22] = ly;
        b[23] = 0;

        (this.border.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;

        const f = this.fillPositions;
        f[0] = lx;
        f[1] = ly;
        f[2] = 0;
        f[3] = rx;
        f[4] = ly;
        f[5] = 0;
        f[6] = rx;
        f[7] = ry;
        f[8] = 0;

        f[9] = lx;
        f[10] = ly;
        f[11] = 0;
        f[12] = rx;
        f[13] = ry;
        f[14] = 0;
        f[15] = lx;
        f[16] = ry;
        f[17] = 0;

        (this.fill.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
    }

    getObject(): THREE.Object3D | null {
        // Preserve compatibility with ToolGizmoManagerService.
        return this.mountedSurface?.kind === 'node-graph' ? null : this.group;
    }

    mount(surface: ToolOperationSurface): void {
        this.unmount();

        this.mountedSurface = surface;

        const style = readBoxSelectStyle();
        this.applyStyle(style);

        if (surface.kind === 'viewport') {
            surface.scene.add(this.group);
            return;
        }

        const element = document.createElement('div');

        Object.assign(element.style, {
            position: 'absolute',
            display: 'none',
            pointerEvents: 'none',
            boxSizing: 'border-box',
            border: `${style.borderWidth}px solid rgba(${style.rgb}, ${style.borderOpacity})`,
            backgroundColor: `rgba(${style.rgb}, ${style.fillOpacity})`,
            zIndex: '30',
        });

        surface.overlayRoot.appendChild(element);
        this.overlayElement = element;
    }

    unmount(): void {
        this.group.removeFromParent();
        this.overlayElement?.remove();
        this.overlayElement = null;
        this.mountedSurface = null;
    }

    private applyStyle(style: BoxSelectStyle): void {
        const borderMaterial = this.border.material as THREE.LineBasicNodeMaterial;

        borderMaterial.colorNode = color(style.colorHex);
        borderMaterial.opacityNode = float(style.borderOpacity);

        const fillMaterial = this.fill.material as THREE.MeshBasicNodeMaterial;

        fillMaterial.colorNode = color(style.colorHex);
        fillMaterial.opacityNode = float(style.fillOpacity);
    }

    dispose(): void {
        this.unmount();
        this.group.removeFromParent();
        this.border.geometry.dispose();
        (this.border.material as THREE.Material).dispose();
        this.fill.geometry.dispose();
        (this.fill.material as THREE.Material).dispose();
    }
}
