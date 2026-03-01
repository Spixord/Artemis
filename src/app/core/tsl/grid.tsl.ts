import {
  abs,
  add,
  cameraPosition,
  clamp,
  div,
  float,
  Fn,
  fract,
  fwidth,
  length,
  max,
  mul,
  positionWorld,
  sub,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { Color } from 'three';

export const createGridUniforms = () => {
  return {
    gridSize: uniform(2.0),
    gridColor: uniform(new Color(0x888888)),
    xAxisColor: uniform(new Color(0xff4444)),
    zAxisColor: uniform(new Color(0x4444ff)),
    fadeDistance: uniform(100.0),
    gridOpacity: uniform(0.25),
    axisThickness: uniform(1.5),
  };
};

const buildGrid = (uniforms: any) => {
  const worldPosXZ = vec2(positionWorld.x, positionWorld.z);

  const dXZ = fwidth(worldPosXZ);
  const deriv = max(dXZ.x, dXZ.y);

  const drawMinorGrid = (size: any, thickness: any) => {
    const gridPos = div(worldPosXZ, size);

    const distVec = mul(abs(sub(fract(sub(gridPos, float(0.5))), float(0.5))), size);

    const lineX = clamp(sub(thickness, div(distVec.x, deriv)), float(0.0), float(1.0));

    const lineZ = clamp(sub(thickness, div(distVec.y, deriv)), float(0.0), float(1.0));

    return max(lineX, lineZ);
  };

  const minorLine = drawMinorGrid(uniforms.gridSize, float(1.0));

  const eps = float(1e-6);

  const axisX = clamp(
    sub(uniforms.axisThickness, div(abs(positionWorld.z), max(fwidth(positionWorld.z), eps))),
    float(0.0),
    float(1.0),
  );

  const axisZ = clamp(
    sub(uniforms.axisThickness, div(abs(positionWorld.x), max(fwidth(positionWorld.x), eps))),
    float(0.0),
    float(1.0),
  );

  const centerAxisMask = max(axisX, axisZ);

  const gridOnly = max(sub(minorLine, centerAxisMask), float(0.0));

  const camXZ = vec2(cameraPosition.x, cameraPosition.z);
  const distToCam = length(sub(camXZ, worldPosXZ));

  let fade = sub(float(1.0), clamp(div(distToCam, uniforms.fadeDistance), float(0.0), float(1.0)));
  fade = mul(fade, fade);

  const mask = mul(max(gridOnly, centerAxisMask), fade);

  return { gridOnly, axisX, axisZ, fade, mask };
};

export const gridColorNode = Fn(([uniforms]: [any]) => {
  const g = buildGrid(uniforms);

  let color: any = vec3(float(0.0));

  color = add(color, mul(g.gridOnly, uniforms.gridColor));
  color = add(color, mul(g.axisX, uniforms.xAxisColor));
  color = add(color, mul(g.axisZ, uniforms.zAxisColor));

  return mul(color, g.fade);
});

export const gridOpacityNode = Fn(([uniforms]: [any]) => {
  const g = buildGrid(uniforms);
  return g.mask;
});
