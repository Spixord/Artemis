import { NodeInput } from '../types/node-graph.types';

const INTEGER_TYPES = new Set(['int', 'Int', 'integer']);
const NUMERIC_TYPES = new Set(['float', 'Float', 'int', 'Int', 'integer', 'number']);
const BOOLEAN_TYPES = new Set(['bool', 'Bool', 'boolean']);
const VECTOR_TYPES = new Set(['vector2', 'vector3', 'vector4', 'Vec3']);

export type InputKind = 'vector' | 'boolean' | 'dropdown' | 'file' | 'numeric' | 'text';

/**
 * Single source of truth for how a NodeInput should render.
 * Order is the priority: vector wins over everything,
 * then boolean/dropdown/file (all select-or-special widgets),
 * then numeric, then plain text as the fallback.
 */
export function getInputKind(input: NodeInput): InputKind {
    if (VECTOR_TYPES.has(input.type)) {
        return 'vector';
    }
    if (BOOLEAN_TYPES.has(input.type)) {
        return 'boolean';
    }
    if (input.widget === 'select' || (input.options?.length ?? 0) > 0) {
        return 'dropdown';
    }
    if (input.type === 'File') {
        return 'file';
    }
    if (NUMERIC_TYPES.has(input.type)) {
        return 'numeric';
    }
    return 'text';
}

export function isVectorInput(input: NodeInput): boolean {
    return getInputKind(input) === 'vector';
}

export function isBooleanInput(input: NodeInput): boolean {
    return getInputKind(input) === 'boolean';
}

export function isDropdownInput(input: NodeInput): boolean {
    return getInputKind(input) === 'dropdown';
}

export function isNumericInput(input: NodeInput): boolean {
    return getInputKind(input) === 'numeric';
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
    const rawMin = input.attributes?.['uisoftmin'];
    const rawMax = input.attributes?.['uisoftmax'];
    const softmin = rawMin !== null && rawMin !== undefined ? Number(rawMin) : undefined;
    const softmax = rawMax !== null && rawMax !== undefined ? Number(rawMax) : undefined;
    return { min: softmin ?? -99999, max: softmax ?? 99999, softmin, softmax };
}
