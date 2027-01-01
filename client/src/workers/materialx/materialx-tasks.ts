import type { WorkerTaskHandler } from '@core/workers/worker-handler.types';
import { generateFromElement, initRuntime, mxState } from './materialx-runtime';
import { runGraphOps } from './materialx-graph-ops';
import { getAttributes, getInputValue } from './materialx-values';
import type {
    MxAssignOp,
    MxExportRequest,
    MxGenerateRequest,
    MxGenerateResult,
    MxGraphOp,
    MxGraphOpResult,
    MxImportDescriptor,
    MxImportResult,
    MxInitResult,
    MxLightDataDto,
    MxLightParams,
} from './materialx-worker.types';

export const initTask: WorkerTaskHandler<void, MxInitResult> = async () => {
    await initRuntime();
    const { doc } = mxState;
    const nodeDefs = [
        ...(doc.getNodeDefs() as any[]).map((d) => ({
            id: d.getName(),
            type: d.getType(),
            category: d.getNodeGroup(),
            description: d.getDocString() || d.getAttribute('doc') || '',
        })),
        ...(doc.getNodeGraphs() as any[]).map((g) => ({
            id: g.getName(),
            type: g.getType(),
            category: g.getCategory(),
            description: g.getDocString() || g.getAttribute('doc') || 'Material node graph',
        })),
    ];
    return { value: { nodeDefs } };
};

export const generateTask: WorkerTaskHandler<MxGenerateRequest, MxGenerateResult> = (req) => {
    const { doc } = mxState;
    const msg: any = {};
    if (!doc.validate(msg)) {
        return { value: { status: 'skipped', reason: 'invalid-doc', message: msg.message } };
    }

    let elem: any;
    let materialName: string;
    if (req.target.kind === 'node') {
        elem = doc.getNode(req.target.name);
        materialName = req.target.name;
    } else {
        const { assignName, groupName, ensureDefault } = req.target;
        let assign =
            getAssignMaterial(doc, assignName, req.lookName) ??
            (groupName ? getAssignMaterial(doc, groupName, req.lookName) : null);
        materialName = assign ? assign.getMaterial() : 'M_Default';
        if (req.cachedMaterials.includes(materialName)) {
            return { value: { status: 'cached', materialName } };
        }
        if (!assign && ensureDefault) {
            setAssign(doc, groupName, `/geo/${groupName}/*`, materialName, req.lookName);
            assign = getAssignMaterial(doc, groupName, req.lookName);
        }
        elem = getMaterialElement(assign);
    }
    if (!elem) {
        return { value: { status: 'skipped', reason: 'no-element' } };
    }

    const category = elem.getCategory();
    if (category === 'dot' && !elem.getChild('in')?.getConnectedNode()) {
        return {
            value: {
                status: 'skipped',
                reason: 'dot-unconnected',
            },
        };
    }
    if (category === 'mix') {
        return { value: { status: 'skipped', reason: 'mix' } };
    }

    return { value: { status: 'ok', ...generateFromElement(elem, materialName) } };
};

function getAssignMaterial(doc: any, assignName: string, lookName = 'L_Default'): any {
    const look = doc.getLook(lookName);

    if (!look) {
        return null;
    }

    return look.getMaterialAssign(assignName);
}

function setAssign(doc: any, assignName: string, geomName: string, materialName: string, lookName: string): void {
    let a = getAssignMaterial(doc, assignName, lookName);
    if (!a) {
        const look = doc.getLook(lookName);
        if (!look) {
            throw new Error(`Look "${lookName}" not found`);
        }
        a = look.addMaterialAssign(assignName);
    }
    a.setGeom(geomName);
    a.setMaterial(materialName);
}

function getMaterialElement(assignMaterial: any): any {
    if (!assignMaterial) {
        return null;
    }

    const material = assignMaterial.getReferencedMaterial();

    if (!material) {
        return null;
    }

    return findShaderElement(material);
}

function findShaderElement(material: any): any {
    const shaderTypes = ['surfaceshader', 'volumeshader', 'displacementshader', 'lightshader'];

    const availableShaders: {
        shaderElem: any;
        shaderType: string;
    }[] = [];

    for (const shaderType of shaderTypes) {
        const shaderInput = material.getInput(shaderType);

        if (!shaderInput) {
            continue;
        }

        const shaderElem = shaderInput.getConnectedNode();

        if (shaderElem) {
            availableShaders.push({
                shaderElem,
                shaderType,
            });
        }
    }

    if (!availableShaders.length) {
        return null;
    }

    return (availableShaders.find((shader) => shader.shaderType === 'surfaceshader') ?? availableShaders[0]).shaderElem;
}

export const graphOpTask: WorkerTaskHandler<{ ops: MxGraphOp[] }, MxGraphOpResult> = ({ ops }) => ({
    value: runGraphOps(ops),
});

export const assignTask: WorkerTaskHandler<MxAssignOp, void> = (op) => {
    const { doc } = mxState;
    if (op.op === 'set') {
        setAssign(doc, op.assignName, op.geomName, op.materialName, op.lookName);
    } else if (getAssignMaterial(doc, op.assignName, op.lookName)) {
        doc.getLook(op.lookName)?.removeMaterialAssign(op.assignName);
    }
    return { value: undefined };
};

// ---------- lights ----------
let lightrig: any = null;

const findLights = (doc: any): any[] => {
    const out: any[] = [];
    for (const n of doc.getNodes()) {
        if (n.getType() === 'lightshader') {
            out.push(n);
        }
    }
    return out;
};

const cleanupLightRig = (doc: any): void => {
    if (!lightrig) {
        return;
    }
    findLights(doc).forEach((l) => {
        try {
            l.getParent()?.removeChild(l.getName());
        } catch (e) {
            console.warn('Failed to remove light node:', e);
        }
    });
    lightrig = null;
};

const createLightMtlx = (mx: any, p: MxLightParams): any => {
    const d = mx.createDocument();
    const light = d.addNode('directional_light', 'dir_light', 'lightshader');
    light.addInput('direction').setValueVector3(new mx.Vector3(p.direction[0], p.direction[1], p.direction[2]));
    light.addInput('color').setValueColor3(new mx.Color3(p.color[0], p.color[1], p.color[2]));
    light.addInput('intensity').setValueFloat(p.intensity);
    return d;
};

const registerLights = (mx: any, lights: any[], genContext: any): MxLightDataDto[] => {
    mx.HwShaderGenerator.unbindLightShaders(genContext);
    const bound: Record<string, number> = {};
    const out: MxLightDataDto[] = [];
    let lightId = 1;
    for (const light of lights) {
        const nodeDef = light.getNodeDef();
        const nodeName = nodeDef.getName();
        if (!bound[nodeName]) {
            bound[nodeName] = lightId;
            mx.HwShaderGenerator.bindLightShader(nodeDef, lightId++, genContext);
        }
        out.push({
            type: bound[nodeName],
            direction: Array.from(light.getValueElement('direction').getValue().getData().data() as ArrayLike<number>),
            color: Array.from(light.getValueElement('color').getValue().getData().data() as ArrayLike<number>),
            intensity: light.getValueElement('intensity').getValue().getData(),
        });
    }
    const o = genContext.getOptions();
    o.hwMaxActiveLightSources = Math.max(o.hwMaxActiveLightSources, lights.length);
    return out;
};

export const setupLightsTask: WorkerTaskHandler<MxLightParams, { lightData: MxLightDataDto[] }> = (p) => {
    const { mx, doc, genContext } = mxState;
    cleanupLightRig(doc);
    lightrig = createLightMtlx(mx, p);
    doc.importLibrary(lightrig);
    return { value: { lightData: registerLights(mx, findLights(doc), genContext) } };
};

// ---------- export ----------
export const exportTask: WorkerTaskHandler<MxExportRequest, { xml: string }> = ({ exportAll, scope }) => {
    const { mx, doc, elements } = mxState;
    const exportDoc = mx.createDocument();
    try {
        if (exportAll) {
            exportDoc.copyContentFrom(doc);
        } else if (scope.kind === 'subgraph') {
            const ng = elements.get(scope.parentNodeId);
            if (ng) {
                exportDoc.addNodeGraph(ng.getName()).copyContentFrom(ng);
            }
        } else {
            scope.nodeIds.forEach((id) => {
                const el = elements.get(id);
                if (!el) {
                    return;
                }
                const name = el.getName();
                if (el instanceof mx.Node) {
                    exportDoc.addNode(el.getCategory(), name, el.getType()).copyContentFrom(el);
                } else if (el instanceof mx.NodeGraph) {
                    exportDoc.addNodeGraph(name).copyContentFrom(el);
                } else if (el instanceof mx.Input) {
                    exportDoc.addInput(name, el.getType()).copyContentFrom(el);
                } else if (el instanceof mx.Output) {
                    exportDoc.addOutput(name, el.getType()).copyContentFrom(el);
                }
            });
            const look = doc.getLook('L_Default');
            if (look) {
                const exportLook = exportDoc.addLook('L_Default');
                look.getMaterialAssigns().forEach((a: any) => {
                    const g = a.getGeom();
                    if (g && g.includes(scope.currentObjectUuid)) {
                        exportLook.addMaterialAssign(a.getName()).copyContentFrom(a);
                    }
                });
            }
        }
        if (exportDoc.getNode('dir_light')) {
            exportDoc.removeNode('dir_light');
        }
        return { value: { xml: mx.writeToXmlString(exportDoc) } };
    } finally {
        exportDoc.delete();
    }
};

// ---------- import ----------
const pendingImport = new Map<string, any>();

export const importTask: WorkerTaskHandler<{ xml: string }, MxImportResult> = async ({ xml }) => {
    const { mx, doc } = mxState;
    const importDoc = mx.createDocument();
    try {
        await mx.readFromXmlString(importDoc, xml);
        pendingImport.clear();
        const descriptors: MxImportDescriptor[] = [];

        importDoc.getNodes().forEach((node: any) => {
            const importName = node.getName();
            const category = node.getCategory();
            const nodeType = node.getType();
            const validName = doc.createValidChildName(importName);
            const el = doc.addNode(category, validName, nodeType);
            el.copyContentFrom(node);
            pendingImport.set(importName, el);

            const outs = el.getOutputs();
            descriptors.push({
                importName,
                name: validName,
                mxName: el.getName(),
                type: nodeType,
                category: nodeType === 'material' ? 'material' : category,
                kind: 'node',
                nodeDefId: `ND_${category}_${nodeType}`,
                inputs: el.getInputs().map((i: any) => ({
                    id: i.getName(),
                    name: i.getName(),
                    type: i.getType(),
                    value: getInputValue(i),
                    connected: !!i.getNodeName(),
                })),
                outputs:
                    outs && outs.length > 0
                        ? outs.map((o: any) => ({
                              id: `${o.getName()}_${o.getType()}`,
                              name: o.getName(),
                              type: o.getType(),
                              connections: [],
                              attributes: getAttributes(o),
                          }))
                        : [{ id: `${nodeType}`, name: 'out', type: nodeType, connections: [], attributes: {} }],
            });
        });

        importDoc.getNodeGraphs().forEach((ng: any) => {
            const importName = ng.getName();
            const validName = doc.createValidChildName(importName);
            const el = doc.addNodeGraph(validName);
            el.copyContentFrom(ng);
            pendingImport.set(importName, el);

            descriptors.push({
                importName,
                name: validName,
                mxName: el.getName(),
                type: el.getType(),
                category: 'nodegraph',
                kind: 'nodegraph',
                nodeDefId: 'ND_nodegraph',
                inputs: el.getInputs().map((i: any) => ({
                    id: i.getName(),
                    name: i.getName(),
                    type: i.getType(),
                    value: getInputValue(i),
                    connected: false,
                    attributes: getAttributes(i),
                })),
                outputs: el.getOutputs().map((o: any) => ({
                    id: o.getName(),
                    name: o.getName(),
                    type: o.getType(),
                    connections: [],
                    attributes: getAttributes(o),
                })),
            });
        });

        const connections: MxImportResult['connections'] = [];
        importDoc.getNodes().forEach((node: any) => {
            const toName = node.getName();
            if (!pendingImport.has(toName)) {
                return;
            }
            node.getInputs().forEach((input: any) => {
                if (input.hasNodeGraphString() && input.hasOutputString()) {
                    connections.push({
                        fromName: input.getNodeGraphString(),
                        outputName: input.getOutputString(),
                        toName,
                        inputName: input.getName(),
                    });
                } else if (input.getNodeName()) {
                    connections.push({
                        fromName: input.getNodeName(),
                        outputName:
                            input.hasOutputString() && input.getOutputString() ? input.getOutputString() : 'out',
                        toName,
                        inputName: input.getName(),
                    });
                }
            });
        });

        let firstMaterialName: string | null = null;
        for (const [importName, el] of pendingImport) {
            if (el.getType() === 'material' && el.getName() !== 'M_Default') {
                firstMaterialName = importName;
                break;
            }
        }

        return { value: { descriptors, connections, firstMaterialName } };
    } finally {
        importDoc.delete();
    }
};

export const bindIdsTask: WorkerTaskHandler<{ ids: Record<string, number> }, void> = ({ ids }) => {
    for (const [name, id] of Object.entries(ids)) {
        const el = pendingImport.get(name);
        if (el) {
            mxState.elements.set(id, el);
        }
    }
    pendingImport.clear();
    return { value: undefined };
};
