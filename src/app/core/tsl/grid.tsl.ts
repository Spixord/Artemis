import {
    abs,
    add,
    cameraPosition,
    clamp,
    div,
    float,
    Fn,
    fract,
    length,
    max,
    mul,
    positionWorld,
    step,
    sub,
    uniform,
    vec2,
    vec3
} from 'three/tsl';
import {Color} from "three";

export const createGridUniforms = () => {
    return {
        gridSize: uniform(2.0),
        gridColor: uniform(new Color(0x888888)),
        xAxisColor: uniform(new Color(0xff4444)),
        zAxisColor: uniform(new Color(0x4444ff)),
        fadeDistance: uniform(100.0),
        gridOpacity: uniform(0.5),
        axisThickness: uniform(5.0)
    };
};

/**
 * Shared builder that returns the small set of nodes used by both
 * the color node and the opacity node.
 */
const buildGrid = (uniforms: any) => {
    const worldPosXZ = vec2(positionWorld.x, positionWorld.z);

    const grid = div(worldPosXZ, uniforms.gridSize);
    const cell = abs(sub(fract(sub(grid, float(0.5))), float(0.5)));

    const lineWidth = float(0.005);

    // (step(edge, x) returns 0 when x < edge, 1 when x >= edge)
    const gridLine = max(
        step(cell.x, lineWidth),
        step(cell.y, lineWidth)
    );

    const axisX = step(abs(positionWorld.x), mul(lineWidth, uniforms.axisThickness));
    const axisZ = step(abs(positionWorld.z), mul(lineWidth, uniforms.axisThickness));
    const axisMask = max(axisX, axisZ);

    // grid-only excludes axis area so colored axes don't get underlying gray
    const gridOnly = max(sub(gridLine, axisMask), float(0.0));

    // fade by camera distance
    const camXZ = vec2(cameraPosition.x, cameraPosition.z);
    const dist = length(sub(camXZ, worldPosXZ));
    let fade = sub(float(1.0), clamp(div(dist, uniforms.fadeDistance), float(0.0), float(1.0)));
    fade = mul(fade, fade); // smooth falloff

    const gridAlpha = mul(gridOnly, mul(fade, uniforms.gridOpacity));
    const axisAlpha = mul(axisMask, fade);
    const mask = max(gridAlpha, axisAlpha);

    return {
        worldPosXZ,
        gridOnly,
        axisX,
        axisZ,
        fade,
        mask
    };
};

/**
 * TSL Color Node for viewport grid system
 */
export const gridColorNode = Fn(([uniforms]: [any]) => {
    const g = buildGrid(uniforms);

    let color: any = vec3(float(0.0));

    // base thin grid lines
    color = add(color, mul(g.gridOnly, mul(uniforms.gridColor, float(1.0))));

    color = add(color, mul(g.axisX, uniforms.xAxisColor));
    color = add(color, mul(g.axisZ, uniforms.zAxisColor));

    return mul(color, g.fade);
});

/**
 * TSL Opacity Node for viewport grid system
 */
export const gridOpacityNode = Fn(([uniforms]: [any]) => {
    const g = buildGrid(uniforms);
    // mask is already combinedLine * fade
    return g.mask;
});
