import * as THREE from 'three/webgpu';
import { color, float, Fn, positionLocal, vec4 } from 'three/tsl';
import { GizmoUpdateContext, IGizmo } from '@core/tools/types/gizmo.types';

const screenSpaceVertex = Fn(() => {
    return vec4(positionLocal.x, positionLocal.y, float(0), float(1));
})();

export class BoxSelectGizmo implements IGizmo {
    private readonly group: THREE.Group;
    private readonly border: THREE.LineSegments;
    private readonly fill: THREE.Mesh;
    private readonly borderPositions: Float32Array;
    private readonly fillPositions: Float32Array;

    constructor() {
        this.group = new THREE.Group();
        this.group.frustumCulled = false;
        this.group.renderOrder = 9999;

        this.borderPositions = new Float32Array(24);
        const borderGeo = new THREE.BufferGeometry();
        borderGeo.setAttribute('position', new THREE.BufferAttribute(this.borderPositions, 3));

        const borderMaterial = new THREE.LineBasicNodeMaterial();
        borderMaterial.colorNode = color(0x63b5ff);
        borderMaterial.opacityNode = float(0.9);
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
        fillMaterial.colorNode = color(0x63b5ff);
        fillMaterial.opacityNode = float(0.08);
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

        const ndcX = (px: number): number => (px / context.canvasWidth) * 2 - 1;
        const ndcY = (py: number): number => 1 - (py / context.canvasHeight) * 2;

        const lx = ndcX(context.x0);
        const ly = ndcY(context.y0);
        const rx = ndcX(context.x1);
        const ry = ndcY(context.y1);

        const b = this.borderPositions;
        b[0] = lx; b[1] = ly; b[2] = 0;
        b[3] = rx; b[4] = ly; b[5] = 0;

        b[6] = rx; b[7] = ly; b[8] = 0;
        b[9] = rx; b[10] = ry; b[11] = 0;

        b[12] = rx; b[13] = ry; b[14] = 0;
        b[15] = lx; b[16] = ry; b[17] = 0;

        b[18] = lx; b[19] = ry; b[20] = 0;
        b[21] = lx; b[22] = ly; b[23] = 0;

        (this.border.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;

        const f = this.fillPositions;
        f[0] = lx; f[1] = ly; f[2] = 0;
        f[3] = rx; f[4] = ly; f[5] = 0;
        f[6] = rx; f[7] = ry; f[8] = 0;

        f[9] = lx; f[10] = ly; f[11] = 0;
        f[12] = rx; f[13] = ry; f[14] = 0;
        f[15] = lx; f[16] = ry; f[17] = 0;

        (this.fill.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
    }

    getObject(): THREE.Object3D | null {
        return this.group;
    }

    dispose(): void {
        this.group.removeFromParent();
        this.border.geometry.dispose();
        (this.border.material as THREE.Material).dispose();
        this.fill.geometry.dispose();
        (this.fill.material as THREE.Material).dispose();
    }
}
