import { mxState } from './materialx-runtime';
import { MX_TYPE_DEFAULTS } from './materialx-worker.types';

const SUFFIX: Record<string, string> = {
    integer: 'Integer',
    float: 'Float',
    boolean: 'Boolean',
    vector2: 'Vector2',
    vector3: 'Vector3',
    vector4: 'Vector4',
    color3: 'Color3',
    color4: 'Color4',
    matrix33: 'Matrix33',
    matrix44: 'Matrix44',
};

export function createVectorOrMatrix(type: string, value: any): any {
    const mx = mxState.mx;
    const ctors: Record<string, any> = {
        vector2: mx.Vector2,
        vector3: mx.Vector3,
        vector4: mx.Vector4,
        color3: mx.Color3,
        color4: mx.Color4,
        matrix33: mx.Matrix33,
        matrix44: mx.Matrix44,
    };
    return ctors[type] ? new ctors[type](...value) : value;
}

export function setValue(
    target: any,
    type: string,
    name: string,
    mode: 'input' | 'output',
    value?: any,
    materialXNode?: any,
): void {
    const safe = mode === 'input' ? (value ?? MX_TYPE_DEFAULTS[type]) : value;
    const t = mode === 'output' ? materialXNode.addOutput(name, type) : target;
    const s = SUFFIX[type];

    if (mode === 'input') {
        if (s) {
            const v = createVectorOrMatrix(type, safe);
            try {
                t[`setInputValue${s}`](name, v);
            } catch {
                t[`setValue${s}`](v);
            }
        } else if (type === 'filename') {
            try {
                t.setInputValueString(name, safe, type);
            } catch {
                t.setValueString(safe, type);
            }
        } else if (type === 'string') {
            try {
                t.setInputValueString(name, safe, type);
            } catch {
                t.setValueString(safe);
            }
        } else {
            const fb = safe ?? '';
            try {
                t.setInputValueString(name, fb, type);
            } catch {
                t.setValueString(fb, type);
            }
        }
        return;
    }

    if (s) t[`setValue${s}`](createVectorOrMatrix(type, safe), type);
    else if (type === 'filename') t.setAttribute('value', safe);
    else if (type === 'string') t.setValueString(safe);
    else t.setAttribute('value', safe ?? '');
}

export function getAttributes(io: any): Record<string, any> {
    const out: Record<string, any> = {};
    (io.getAttributeNames() as string[]).forEach((a) => {
        if (!['name', 'type', 'value'].includes(a)) out[a] = io.getAttribute(a);
    });
    return out;
}

export function getNodeValue(el: any): any {
    if (!el.hasValue()) return undefined;
    const type = el.getType();
    const data = el.getValue().getData();
    const sizes: Record<string, number> = {
        vector2: 2,
        vector3: 3,
        color3: 3,
        vector4: 4,
        color4: 4,
        matrix33: 3,
        matrix44: 4,
    };
    const size = sizes[type];
    if (size === undefined) return data;
    const r: number[] = [];
    if (type === 'matrix33' || type === 'matrix44') {
        for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) r.push(data.getItem(i, j));
    } else {
        for (let i = 0; i < size; i++) r.push(data.getItem(i));
    }
    return r;
}

export function getInputValue(input: any): any {
    const type = input.getType();
    const s = input.getValueString();
    if (!s) return null;
    switch (type) {
        case 'float':
        case 'integer':
            return parseFloat(s);
        case 'boolean':
            return s === 'true';
        case 'color3':
        case 'color4':
        case 'vector2':
        case 'vector3':
        case 'vector4':
            return s.split(',').map((v: string) => parseFloat(v.trim()));
        default:
            return s;
    }
}
