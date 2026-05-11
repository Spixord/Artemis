import {NodeInput} from '../types/node-graph.types';

const INTEGER_TYPES = new Set(['int', 'Int', 'integer']);
const NUMERIC_TYPES = new Set(['float', 'Float', 'int', 'Int', 'integer', 'number']);

export function isNumericInput(input: NodeInput): boolean {
  return NUMERIC_TYPES.has(input.type);
}

export function isIntegerInput(input: NodeInput): boolean {
  return INTEGER_TYPES.has(input.type);
}

export function getNumericStep(input: NodeInput): number {
  const uiMin = input.attributes?.['uisoftmin'];
  const uiMax = input.attributes?.['uisoftmax'];
  if (uiMin != null && uiMax != null) {
    return (Number(uiMax) - Number(uiMin)) / 100;
  }
  return isIntegerInput(input) ? 1 : 0.01;
}

export function getNumericBounds(input: NodeInput): { min: number; max: number; softmin?: number; softmax?: number } {
  const softmin = input.attributes?.['uisoftmin'] != null ? Number(input.attributes['uisoftmin']) : undefined;
  const softmax = input.attributes?.['uisoftmax'] != null ? Number(input.attributes['uisoftmax']) : undefined;
  return {min: softmin ?? -99999, max: softmax ?? 99999, softmin, softmax};
}
