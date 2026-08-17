import {NodeInput} from '../types/node-graph.types';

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

export function getNumericBounds(input: NodeInput): {
    min: number;
    max: number;
    softmin?: number;
    softmax?: number;
} {
    const attrs = input.attributes ?? {};

    const toNumber = (value: unknown): number | undefined => {
        if (value === null || value === undefined || value === '') {
            return undefined;
        }

        const number = Number(value);
        return Number.isFinite(number) ? number : undefined;
    };

    const uimin = toNumber(attrs['uimin']);
    const uimax = toNumber(attrs['uimax']);
    const uisoftmin = toNumber(attrs['uisoftmin']);
    const uisoftmax = toNumber(attrs['uisoftmax']);

    const min = uimin ?? -99999;
    const max = uimax ?? 99999;

    const softmin = uisoftmin ?? (uimin !== undefined ? min : undefined);
    const softmax = uisoftmax ?? (uimax !== undefined ? max : undefined);

    return {
        min,
        max,
        softmin,
        softmax,
    };
}

export function getNumericStep(input: NodeInput): number {
    const rawStep = input.attributes?.['uistep'];

    if (rawStep !== null && rawStep !== undefined && rawStep !== '') {
        const step = Number(rawStep);

        if (Number.isFinite(step) && step > 0) {
            return step;
        }
    }

    const { softmin, softmax, min, max } = getNumericBounds(input);

    const lo = softmin ?? min;
    const hi = softmax ?? max;

    if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) {
        return isIntegerInput(input) ? Math.max(1, Math.round((hi - lo) / 100)) : (hi - lo) / 100;
    }

    return isIntegerInput(input) ? 1 : 0.01;
}
