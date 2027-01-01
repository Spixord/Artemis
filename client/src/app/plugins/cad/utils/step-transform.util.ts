export type Vec3 = [number, number, number];

export type DecomposedTransform = {
    translation: Vec3;
    rotation: Vec3; // radians, glam EulerRot::XYZ (R = Rx * Ry * Rz)
    scale: Vec3;
};

const EPS = 1e-8;

export function isIdentityTransform(t: DecomposedTransform, eps = 1e-6): boolean {
    return (
        t.translation.every((v) => Math.abs(v) < eps) &&
        t.rotation.every((v) => Math.abs(v) < eps) &&
        t.scale.every((v) => Math.abs(v - 1) < eps)
    );
}

/** `m` is a row-major 3x4: [r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz]. */
export function decomposeStepTransform(m: readonly number[]): DecomposedTransform {
    if (m.length < 12) {
        return { translation: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    }

    const len = (a: number, b: number, c: number): number => {
        const l = Math.hypot(a, b, c);
        return l > EPS ? l : 1;
    };

    let sx = len(m[0], m[4], m[8]);
    const sy = len(m[1], m[5], m[9]);
    const sz = len(m[2], m[6], m[10]);

    let r00 = m[0] / sx;
    let r10 = m[4] / sx;
    let r20 = m[8] / sx;
    const r01 = m[1] / sy;
    const r11 = m[5] / sy;
    const r21 = m[9] / sy;
    const r02 = m[2] / sz;
    const r12 = m[6] / sz;
    const r22 = m[10] / sz;

    // A mirrored placement can't be expressed as a pure rotation; push the flip into scale X.
    const det = r00 * (r11 * r22 - r12 * r21) - r01 * (r10 * r22 - r12 * r20) + r02 * (r10 * r21 - r11 * r20);

    if (det < 0) {
        sx = -sx;
        r00 = -r00;
        r10 = -r10;
        r20 = -r20;
    }

    // R = Rx(a) * Ry(b) * Rz(c)
    const b = Math.asin(Math.max(-1, Math.min(1, r02)));
    let a: number;
    let c: number;

    if (Math.abs(r02) < 0.999999) {
        a = Math.atan2(-r12, r22);
        c = Math.atan2(-r01, r00);
    } else {
        a = Math.atan2(r21, r11); // gimbal lock: fold Z into X
        c = 0;
    }

    return {
        translation: [m[3], m[7], m[11]],
        rotation: [a, b, c],
        scale: [sx, sy, sz],
    };
}
