import GenShaderModuleFactory from '@assets/wasm/JsMaterialXGenShader.js';
import { buildWgslManifest } from '@core/domains/materialx/services/wgslmanifest';

export const mxState: { mx: any; doc: any; gen: any; genContext: any; stdlib: any; elements: Map<number, any> } = {
    mx: null,
    doc: null,
    gen: null,
    genContext: null,
    stdlib: null,
    elements: new Map(),
};
let initPromise: Promise<void> | null = null;

export function initRuntime(): Promise<void> {
    return (initPromise ??= (async () => {
        const mx = await GenShaderModuleFactory({ locateFile: (p: string) => `/editor/assets/wasm/${p}` });
        const gen = mx.WgslShaderGenerator.create();
        const genContext = new mx.GenContext(gen);
        const stdlib = mx.loadStandardLibraries(genContext);
        const doc = mx.createDocument();
        doc.setDataLibrary(stdlib);

        // moved from MaterialXShaderService.initDefaultConfig (everything except generateShaderMaterial)
        if (!doc.getLook('L_Default')) {
            doc.addLook('L_Default');
        }
        const surfaceNode = doc.addNode('standard_surface', 'surface', 'surfaceshader');
        const materialNode = doc.addMaterialNode('M_Default');
        materialNode.addInput('surfaceshader', 'surfaceshader').setConnectedNode(surfaceNode);

        Object.assign(mxState, { mx, doc, gen, genContext, stdlib });
    })().catch((e) => {
        initPromise = null;
        throw e;
    }));
}

/** Emscripten throws numeric exception pointers; worker-host's serializeError would turn them into "1234". */
export function unwrapMxError(e: unknown): Error {
    if (typeof e === 'number') {
        try {
            return new Error(mxState.mx.getExceptionMessage(e));
        } catch {
            /* fallthrough */
        }
    }
    return e instanceof Error ? e : new Error(String(e));
}

export function generateFromElement(elem: any, materialName: string) {
    const { mx, gen, genContext } = mxState;
    const isTransparent = mx.isTransparentSurface(elem, gen.getTarget());
    const options = genContext.getOptions();
    options.hwSrgbEncodeOutput = true;
    options.hwTransparency = isTransparent;
    options.shaderInterfaceType = mx.ShaderInterfaceType.SHADER_INTERFACE_COMPLETE;

    let shader: any;
    try {
        shader = gen.generate(elem.getNamePath?.() ?? elem.getName?.() ?? 'UNKNOWN', elem, genContext);
    } catch (e) {
        throw unwrapMxError(e);
    }

    const wgsl = shader.getSourceCode('pixel');
    const manifest = buildWgslManifest(shader, wgsl);
    const pixelStage = shader.getStage('pixel');

    const textures: { key: string; file: string }[] = [];
    const uniformPaths: [string, string][] = [];
    for (const block of Object.values<any>(pixelStage.getUniformBlocks())) {
        if (block.empty()) {
            continue;
        }
        for (let i = 0; i < block.size(); ++i) {
            const v = block.get(i);
            const name: string = v.getVariable();
            const path = v.getPath();
            if (path) {
                uniformPaths.push([path, name]);
            }
            if (v.getType().getName() === 'filename') {
                const file = v.getValue()?.getData();
                if (file) {
                    textures.push({ key: name.replace(/_(file|texture)$/, ''), file });
                }
            }
        }
    }
    return { materialName, isTransparent, wgsl, manifest, textures, uniformPaths };
}
