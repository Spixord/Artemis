import type {
    Node,
    NodeConnection,
    NodeInput,
    NodeOutput,
    SubgraphData,
} from '@core/domains/node-graph/types/node-graph.types';
import { mxState, unwrapMxError } from './materialx-runtime';
import { getAttributes, getNodeValue, setValue } from './materialx-values';
import {
    MX_TYPE_DEFAULTS,
    type MxGraphOp,
    type MxGraphOpResult,
    type MxInterfaceDto,
    type MxNodeDescriptor,
} from './materialx-worker.types';

type Op<K extends MxGraphOp['op']> = Extract<MxGraphOp, { op: K }>;

export function runGraphOps(ops: MxGraphOp[]): MxGraphOpResult {
    const results: unknown[] = [];
    const errors: (string | null)[] = [];
    for (const op of ops) {
        try {
            results.push(runOp(op));
            errors.push(null);
        } catch (e) {
            results.push(null);
            errors.push(unwrapMxError(e).message);
        }
    }
    return { results, errors };
}

function runOp(op: MxGraphOp): unknown {
    switch (op.op) {
        case 'addNode':
            return addNodeOp(op);
        case 'addCustomNodeGraph':
            return addCustomNodeGraphOp(op);
        case 'removeNode':
            return removeNodeOp(op);
        case 'setValue':
            return setValueOp(op);
        case 'connect':
            return connectOp(op);
        case 'disconnect':
            return disconnectOp(op);
        case 'readInterfaces':
            return readInterfacesOp(op);
        case 'readSubgraph':
            return readSubgraphOp(op);
        case 'clearElements':
            mxState.elements.clear();
            return null;
    }
}

const copyAttrs = (from: any, to: any, skip: string[]): void =>
    (from.getAttributeNames() as string[]).forEach((a) => {
        if (!skip.includes(a)) {
            to.setAttribute(a, from.getAttribute(a));
        }
    });

function discoverInterfaceInputs(graph: any): Map<string, string> {
    const found = new Map<string, string>();
    graph.getNodes().forEach((n: any) =>
        n.getInputs().forEach((input: any) => {
            if (input.hasInterfaceName()) {
                const name = input.getInterfaceName();
                if (!found.has(name)) {
                    found.set(name, input.getType());
                }
            }
        }),
    );
    return found;
}

// ---------- add ----------
function addNodeOp(op: Op<'addNode'>): MxNodeDescriptor | null {
    const { doc, elements } = mxState;
    const parent = op.ctx.parentNodeId !== null ? elements.get(op.ctx.parentNodeId) : null;

    if (op.category === 'input' || op.category === 'output') {
        return addStandaloneIO(parent ?? doc, op);
    }

    const ng = doc.getNodeGraph(op.nodeDefId);
    if (ng && !op.ctx.inSubgraph) {
        return addNodeGraphInstance(ng, op);
    }

    const nodeDef = doc.getNodeDef(op.nodeDefId);
    if (!nodeDef) {
        return null;
    }

    const el = (parent ?? doc).addNodeInstance(nodeDef, doc.createValidChildName(op.nodeName));
    elements.set(op.nodeId, el);

    return {
        name: op.nodeName,
        mxName: el.getName(),
        type: el.getType(),
        category: nodeDef.getNodeGroup(),
        kind: 'node',
        nodeDefId: op.nodeDefId,
        inputs: extractInputs(nodeDef, el),
        outputs: extractOutputs(nodeDef, el),
    };
}

function addStandaloneIO(target: any, op: Op<'addNode'>): MxNodeDescriptor {
    const name = target.createValidChildName(op.nodeName);
    const isInput = op.category === 'input';
    const el = isInput ? target.addInput(name, op.type) : target.addOutput(name, op.type);
    if (isInput) {
        setValue(el, op.type, name, 'input', null, null);
    }
    mxState.elements.set(op.nodeId, el);

    return {
        name,
        mxName: name,
        type: op.type,
        category: op.category,
        kind: isInput ? 'input' : 'output',
        nodeDefId: op.nodeDefId,
        inputs: [
            {
                id: isInput ? `${op.nodeId}_input_value` : `${op.nodeId}_input_in`,
                name: isInput ? 'value' : 'in',
                type: op.type,
                value: MX_TYPE_DEFAULTS[op.type] || null,
                connected: false,
            },
        ],
        outputs: [{ id: `${op.nodeId}_output_out`, name: 'out', type: op.type, connections: [] }],
    };
}

function addNodeGraphInstance(nodeGraph: any, op: Op<'addNode'>): MxNodeDescriptor {
    const { doc } = mxState;
    const inst = doc.addNodeGraph(doc.createValidChildName(op.nodeDefId));
    if (nodeGraph.hasNodeDefString()) {
        inst.setNodeDefString(nodeGraph.getNodeDefString());
    }

    const originals = nodeGraph.getNodes();
    const mapping = new Map<string, any>();

    originals.forEach((o: any) => {
        const n = inst.addNode(o.getCategory(), doc.createValidChildName(o.getName()), o.getType());
        o.getInputs().forEach((input: any) => {
            const ni = n.addInput(input.getName(), input.getType());
            copyAttrs(input, ni, ['name', 'type']);
            if (input.hasInterfaceName()) {
                ni.setConnectedInterfaceName(input.getInterfaceName());
            } else if (input.hasValue()) {
                ni.copyContentFrom(input);
            }
        });
        mapping.set(o.getName(), n);
    });

    originals.forEach((o: any) => {
        const n = mapping.get(o.getName());
        if (!n) {
            return;
        }
        o.getInputs().forEach((input: any) => {
            if (input.hasNodeName() && !input.hasInterfaceName()) {
                const src = mapping.get(input.getNodeName());
                if (src && n.getInput(input.getName())) {
                    n.setConnectedNode(input.getName(), src);
                }
            }
        });
    });

    nodeGraph.getInputs().forEach((oi: any) => {
        const ni = inst.addInput(oi.getName(), oi.getType());
        copyAttrs(oi, ni, ['name', 'type']);
        if (oi.hasValue()) {
            ni.copyContentFrom(oi);
        }
    });

    const ifaceOutputs = nodeGraph.getOutputs();
    ifaceOutputs.forEach((oo: any) => {
        const no = inst.addOutput(oo.getName(), oo.getType());
        if (!oo.hasNodeName()) {
            return;
        }
        const src = mapping.get(oo.getNodeName());
        if (!src) {
            return;
        }
        if (oo.hasOutputString()) {
            no.setConnectedNode(src, oo.getOutputString());
        } else {
            no.setConnectedNode(src);
        }
    });

    const inputs: NodeInput[] = [];
    discoverInterfaceInputs(inst).forEach((type, name) => {
        const ex = inst.getInput(name);
        inputs.push({
            id: `${name}-${type}`,
            name,
            type,
            value: ex && ex.hasValue() ? getNodeValue(ex) : MX_TYPE_DEFAULTS[type] || null,
            connected: false,
            attributes: ex ? getAttributes(ex) : {},
        });
    });

    const outputs = ifaceOutputs.map((o: any) => ({
        id: '' as any, // main thread assigns
        name: o.getName(),
        type: o.getType(),
        connections: [],
        attributes: getAttributes(o),
    }));

    mxState.elements.set(op.nodeId, inst);
    return {
        name: op.nodeDefId,
        mxName: inst.getName(),
        type: inst.getType(),
        category: 'nodegraph',
        kind: 'nodegraph',
        nodeDefId: nodeGraph.getName(),
        inputs,
        outputs,
    };
}

function addCustomNodeGraphOp(op: Op<'addCustomNodeGraph'>): MxNodeDescriptor {
    const ng = mxState.doc.addNodeGraph(op.nodeGraphName);
    mxState.elements.set(op.nodeId, ng);
    return {
        name: op.nodeGraphName,
        mxName: ng.getName(),
        type: ng.getType(),
        category: 'nodegraph',
        kind: 'nodegraph',
        nodeDefId: op.nodeGraphName,
        inputs: [],
        outputs: [],
    };
}

function extractInputs(nodeDef: any, el: any): NodeInput[] {
    const inputs: NodeInput[] = [];
    const collect = (def: any): void => {
        if (!def) {
            return;
        }
        if (def.hasInheritString()) {
            collect(mxState.doc.getNodeDef(def.getInheritString()));
        }
        (def.getInputs() as any[]).forEach((input) => {
            const name = input.getName();
            if (!el.getInput(name)) {
                el.addInputFromNodeDef(name);
            }
            if (input.getValue() === null) {
                setValue(el, input.getType(), name, 'input', null, null);
            }
            const idx = inputs.findIndex((i) => i.name === name);
            const data = {
                id: idx >= 0 ? inputs[idx].id : `${name}-${input.getType()}`,
                name,
                type: input.getType(),
                value: getNodeValue(input),
                connected: !!input.getConnectedNode(),
                attributes: getAttributes(input),
            };
            if (idx >= 0) {
                inputs[idx] = data;
            } else {
                inputs.push(data);
            }
        });
    };
    collect(nodeDef);
    return inputs;
}

function extractOutputs(nodeDef: any, el: any): NodeOutput[] {
    const outputs: NodeOutput[] = [];
    const collect = (def: any): void => {
        if (!def) {
            return;
        }
        if (def.hasInheritString()) {
            collect(mxState.doc.getNodeDef(def.getInheritString()));
        }
        (def.getOutputs() as any[]).forEach((output) => {
            const name = output.getName();
            if (output.getValue() !== null) {
                setValue(null, output.getType(), name, 'output', getNodeValue(output), el);
                el.getOutput(name);
            } else if (!el.getOutput(name)) {
                el.addOutput(name, output.getType());
            }
            const idx = outputs.findIndex((o) => o.name === name);
            const data = {
                id: idx >= 0 ? outputs[idx].id : `${name}-${output.getType()}`,
                name,
                type: output.getType(),
                connections: idx >= 0 ? outputs[idx].connections : [],
                attributes: getAttributes(output),
            };
            if (idx >= 0) {
                outputs[idx] = data;
            } else {
                outputs.push(data);
            }
        });
    };
    collect(nodeDef);
    return outputs;
}

// ---------- remove / values / connections ----------
function removeNodeOp(op: Op<'removeNode'>): null {
    const el = mxState.elements.get(op.nodeId);
    if (el) {
        mxState.doc.removeChild(el.getName());
        mxState.elements.delete(op.nodeId);
    }
    return null;
}

function resolveElement(nodeId: number, ctx: { parentNodeId: number | null; nodeName: string }): any {
    const direct = mxState.elements.get(nodeId);
    if (direct) {
        return direct;
    }
    const parent = ctx.parentNodeId !== null ? mxState.elements.get(ctx.parentNodeId) : null;
    return parent?.getNodes().find((n: any) => n.getName() === ctx.nodeName) ?? null;
}

function setValueOp(op: Op<'setValue'>): null {
    const el = resolveElement(op.nodeId, op.ctx);
    const input = el?.getInput(op.inputName);
    if (input && !input.getConnectedNode()) {
        setValue(el, op.type, op.inputName, 'input', op.value, null);
    }
    return null;
}

export function connectOp(op: Op<'connect'>): null {
    const to = mxState.elements.get(op.toNodeId);
    const from = mxState.elements.get(op.fromNodeId);
    if (!to || !from) {
        return null;
    }
    switch (op.kind) {
        case 'interface':
            to.getInput(op.toInputName).setConnectedInterfaceName(op.fromNodeName);
            break;
        case 'output':
            to.setConnectedNode(from);
            break;
        case 'nodegraph':
            to.setConnectedOutput(op.toInputName, from.getOutput(op.fromOutputName));
            if (from.getOutputs().length === 1) {
                to.getInput(op.toInputName).removeAttribute('output');
            }
            break;
        default:
            to.setConnectedNode(op.toInputName, from);
    }
    return null;
}

export function disconnectOp(op: Op<'disconnect'>): null {
    const to = mxState.elements.get(op.toNodeId);
    if (!to) {
        return null;
    }
    const input = to.getInput(op.toInputName);
    if (input) {
        input.setConnectedNode(null);
    }
    if (op.restoreValue !== undefined && op.restoreValue !== null) {
        setValue(to, op.type, op.toInputName, 'input', op.restoreValue, null);
    }
    return null;
}

// ---------- reads ----------
function readInterfacesOp(op: Op<'readInterfaces'>): MxInterfaceDto | null {
    const el = mxState.elements.get(op.nodeId);
    if (!el || !(el instanceof mxState.mx.NodeGraph)) {
        return null;
    }
    const inputs: MxInterfaceDto['inputs'] = [];
    discoverInterfaceInputs(el).forEach((type, name) => {
        const ex = el.getInput(name);
        inputs.push({
            name,
            type,
            value: ex && ex.hasValue() ? getNodeValue(ex) : MX_TYPE_DEFAULTS[type] || null,
            attributes: ex ? getAttributes(ex) : {},
        });
    });
    const outputs = el
        .getOutputs()
        .map((o: any) => ({ name: o.getName(), type: o.getType(), attributes: getAttributes(o) }));
    return { inputs, outputs };
}

const subInputs = (n: any): NodeInput[] =>
    n.getInputs().map((i: any) => ({
        id: `${i.getName()}`,
        name: i.getName(),
        type: i.getType(),
        value: getNodeValue(i),
        connected: !!i.getConnectedNode(),
        attributes: getAttributes(i),
    }));

const subOutputs = (n: any): NodeOutput[] => {
    const outs: NodeOutput[] = [
        {
            id: `${n.getName()}-${n.getType()}`,
            name: 'out',
            type: n.getType() || 'float',
            connections: [],
            attributes: {},
        },
    ];
    n.getOutputs().forEach((o: any) => {
        if (o.getName() !== 'out') {
            outs.push({
                id: `${o.getName()}-${o.getType()}`,
                name: o.getName(),
                type: o.getType(),
                connections: [],
                attributes: getAttributes(o),
            });
        }
    });
    return outs;
};

function readSubgraphOp(op: Op<'readSubgraph'>): SubgraphData {
    const ng = mxState.elements.get(op.nodeId);
    if (!ng || !(ng instanceof mxState.mx.NodeGraph)) {
        return { nodes: [], connections: [] };
    }

    const nodes: Node[] = [];
    const connections: NodeConnection[] = [];
    const idByName = new Map<string, number>();
    let seq = 1;
    let connSeq = 1;

    const add = (name: string, rest: Partial<Node>): Node => {
        const nodeId = seq++;
        idByName.set(name, nodeId);
        const n = {
            uuid: `tmp-${nodeId}`,
            nodeId,
            name,
            kind: 'material',
            position: { x: 100, y: 100 },
            collapsed: false,
            ...rest,
        } as Node;
        nodes.push(n);
        return n;
    };

    const link = (srcId: number | undefined, tgtId: number | undefined, outName: string, inName: string): void => {
        if (!srcId || !tgtId) {
            return;
        }
        const s = nodes.find((n) => n.nodeId === srcId);
        const t = nodes.find((n) => n.nodeId === tgtId);
        const so = s?.outputs.find((o) => o.name === outName);
        const ti = t?.inputs.find((i) => i.name === inName);
        if (!s || !t || !so || !ti) {
            return;
        }
        const connectionId = connSeq++;
        connections.push({
            uuid: `tmp-c${connectionId}`,
            connectionId,
            fromNodeId: srcId,
            fromNodeUuid: s.uuid,
            fromOutputId: so.id,
            toNodeId: tgtId,
            toNodeUuid: t.uuid,
            toInputId: ti.id,
            type: so.type,
        });
        so.connections.push(ti.id);
        ti.connected = true;
        ti.connectionId = connectionId;
    };

    const internal = ng.getNodes();
    internal.forEach((n: any) => {
        const cat = n.getCategory();
        add(n.getName(), { category: cat, nodeDefId: cat, inputs: subInputs(n), outputs: subOutputs(n) });
    });

    discoverInterfaceInputs(ng).forEach((type, name) => {
        add(name, {
            category: 'input',
            nodeDefId: type,
            inputs: [{ id: `${type}`, name: 'value', type, value: MX_TYPE_DEFAULTS[type] || null, connected: false }],
            outputs: [{ id: `${type}`, name: 'out', type, connections: [] }],
        });
    });

    const ifaceOutputs = ng.getOutputs();
    ifaceOutputs.forEach((o: any) => {
        const id = seq;
        const t = o.getType();
        add(o.getName(), {
            category: 'output',
            nodeDefId: t,
            inputs: [{ id: `${id}_input_in`, name: 'in', type: t, value: null, connected: false }],
            outputs: [{ id: `${id}_output_out`, name: 'out', type: t, connections: [] }],
        });
    });

    internal.forEach((n: any) => {
        const tgt = idByName.get(n.getName());
        n.getInputs().forEach((input: any) => {
            if (input.hasNodeName()) {
                link(
                    idByName.get(input.getNodeName()),
                    tgt,
                    input.hasOutputString() ? input.getOutputString() : 'out',
                    input.getName(),
                );
            } else if (input.hasInterfaceName()) {
                link(idByName.get(input.getInterfaceName()), tgt, 'out', input.getName());
            }
        });
    });

    ifaceOutputs.forEach((o: any) => {
        if (!o.hasNodeName()) {
            return;
        }
        link(
            idByName.get(o.getNodeName()),
            idByName.get(o.getName()),
            o.hasOutputString() ? o.getOutputString() : 'out',
            'in',
        );
    });

    return { nodes, connections };
}
