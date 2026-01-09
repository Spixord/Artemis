import { inject, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { NodeDefinition } from '@core/domains/node-graph/types/node-graph.types';
import {MaterialXWasmService} from "@core/domains/materialx/services/materialx-wasm.service";

@Injectable({
  providedIn: 'root',
})
export class NodePaletteService {
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private nodeDefsSubject = new BehaviorSubject<NodeDefinition[]>([]);

  public nodeDefs$ = this.nodeDefsSubject.asObservable();

  private categorizedNodes: Map<string, NodeDefinition[]> = new Map();

  public get nodeDefs() {
    return this.nodeDefsSubject.value;
  }

  initializeNodeDefinitions(): void {
    const doc = this.materialXWasmService.createDocument();
    const nodeDefs: NodeDefinition[] = [];

    // Get all MaterialX node definitions dynamically
    const allNodeDefs = doc.getNodeDefs() as any[];

    allNodeDefs.forEach((nodeDef: any) => {
      if (nodeDef) {
        const definition = this.createNodeDefinition(nodeDef);
        nodeDefs.push(definition);
      }
    });

    // Get all MaterialX node graphs dynamically
    const allNodeGraphs = doc.getNodeGraphs() as any[];

    allNodeGraphs.forEach((nodeGraph: any) => {
      if (nodeGraph) {
        const definition = this.createNodeGraphDefinition(nodeGraph);
        nodeDefs.push(definition);
      }
    });

    this.categorizeNodes(nodeDefs);
    this.nodeDefsSubject.next(nodeDefs);
  }

  private createNodeDefinition(nodeDef: any): NodeDefinition {
    return {
      id: nodeDef.getName(),
      name: this.getDisplayName(nodeDef.getName()),
      category: this.getCategoryFromNodeDef(nodeDef.getName()),
      type: '',
      description: nodeDef.getDocString() || nodeDef.getAttribute('doc') || '',
    };
  }

  private createNodeGraphDefinition(nodeGraph: any): NodeDefinition {
    const nodeGraphId = nodeGraph.getName();
    return {
      id: nodeGraphId,
      name: this.getDisplayNameForNodeGraph(nodeGraphId),
      category: 'Material Graph',
      type: '',
      description:
        nodeGraph.getDocString() ||
        nodeGraph.getAttribute('doc') ||
        'Material node graph',
    };
  }

  private categorizeNodes(nodeDefs: NodeDefinition[]): void {
    this.categorizedNodes.clear();

    nodeDefs.forEach((nodeDef) => {
      const category = nodeDef.category;
      if (!this.categorizedNodes.has(category)) {
        this.categorizedNodes.set(category, []);
      }
      this.categorizedNodes.get(category)!.push(nodeDef);
    });
  }

  getNodesByCategory(category: string): NodeDefinition[] {
    return this.categorizedNodes.get(category) || [];
  }

  getCategories(): string[] {
    return Array.from(this.categorizedNodes.keys());
  }

  searchNodes(query: string): NodeDefinition[] {
    const allNodes = this.nodeDefsSubject.value;
    const lowercaseQuery = query.toLowerCase();

    return allNodes.filter(
      (node) =>
        node.name.toLowerCase().includes(lowercaseQuery) ||
        node.category.toLowerCase().includes(lowercaseQuery) ||
        node.description.toLowerCase().includes(lowercaseQuery),
    );
  }

  private getDisplayName(nodeDefId: string): string {
    // ND_standard_surface_surfaceshader -> StandardSurface
    return nodeDefId
      .replace(/^ND_/, '') // remove prefix
      .replace(/_/g, '_') // remove underscores (no spaces)
      .replace(/\b\w/g, (l) => l.toUpperCase()); // capitalize words
  }

  private getDisplayNameForNodeGraph(nodeGraphId: string): string {
    // Remove NG_, IMPL_, IMP_ prefixes and format the name
    return nodeGraphId
      .replace(/^(NG_|IMPL_|IMP_)/, '') // remove prefixes
      .replace(/_/g, ' ') // replace underscores with spaces
      .replace(/\b\w/g, (l) => l.toUpperCase()) // capitalize each word
      .trim();
  }

  public getCategoryFromNodeDef(nodeDefId: string): string {
    // Surface Shaders
    if (
      nodeDefId.includes('surfaceshader') ||
      nodeDefId.includes('standard_surface') ||
      nodeDefId.includes('disney_principled') ||
      nodeDefId.includes('gltf_pbr') ||
      nodeDefId.includes('open_pbr') ||
      nodeDefId.includes('UsdPreviewSurface')
    ) {
      return 'Surface Shader';
    }

    // BSDFs
    if (
      nodeDefId.includes('_bsdf') ||
      nodeDefId.includes('lama_') ||
      nodeDefId.includes('diffuse') ||
      nodeDefId.includes('conductor') ||
      nodeDefId.includes('dielectric') ||
      nodeDefId.includes('subsurface') ||
      nodeDefId.includes('sheen') ||
      nodeDefId.includes('hair')
    ) {
      return 'BSDF';
    }

    // EDFs and Lights
    if (
      nodeDefId.includes('_edf') ||
      nodeDefId.includes('_light') ||
      nodeDefId.includes('emission') ||
      nodeDefId.includes('uniform_edf') ||
      nodeDefId.includes('conical_edf')
    ) {
      return 'Light/EDF';
    }

    // VDFs
    if (
      nodeDefId.includes('_vdf') ||
      nodeDefId.includes('absorption') ||
      nodeDefId.includes('anisotropic_vdf')
    ) {
      return 'Volume';
    }

    // Materials
    if (nodeDefId.includes('material') || nodeDefId.includes('surface_unlit')) {
      return 'Material';
    }

    // Textures and Images
    if (
      nodeDefId.includes('image') ||
      nodeDefId.includes('tiledimage') ||
      nodeDefId.includes('latlongimage') ||
      nodeDefId.includes('hextiledimage') ||
      nodeDefId.includes('triplanarprojection') ||
      nodeDefId.includes('UsdUVTexture')
    ) {
      return 'Texture';
    }

    // Procedural Patterns
    if (
      nodeDefId.includes('noise') ||
      nodeDefId.includes('fractal') ||
      nodeDefId.includes('cellnoise') ||
      nodeDefId.includes('worleynoise') ||
      nodeDefId.includes('unifiednoise') ||
      nodeDefId.includes('random') ||
      nodeDefId.includes('checkerboard') ||
      nodeDefId.includes('line') ||
      nodeDefId.includes('circle') ||
      nodeDefId.includes('cloverleaf') ||
      nodeDefId.includes('hexagon') ||
      nodeDefId.includes('grid') ||
      nodeDefId.includes('crosshatch') ||
      nodeDefId.includes('tiled')
    ) {
      return 'Procedural';
    }

    // Geometric Properties
    if (
      nodeDefId.includes('position') ||
      nodeDefId.includes('normal') ||
      nodeDefId.includes('tangent') ||
      nodeDefId.includes('bitangent') ||
      nodeDefId.includes('texcoord') ||
      nodeDefId.includes('geom') ||
      nodeDefId.includes('UsdPrimvarReader') ||
      nodeDefId.includes('viewdirection') ||
      nodeDefId.includes('facingratio')
    ) {
      return 'Geometry';
    }

    // Math Operations
    if (
      nodeDefId.includes('add') ||
      nodeDefId.includes('subtract') ||
      nodeDefId.includes('multiply') ||
      nodeDefId.includes('divide') ||
      nodeDefId.includes('modulo') ||
      nodeDefId.includes('power') ||
      nodeDefId.includes('sqrt') ||
      nodeDefId.includes('sin') ||
      nodeDefId.includes('cos') ||
      nodeDefId.includes('tan') ||
      nodeDefId.includes('asin') ||
      nodeDefId.includes('acos') ||
      nodeDefId.includes('atan2') ||
      nodeDefId.includes('ln') ||
      nodeDefId.includes('exp') ||
      nodeDefId.includes('floor') ||
      nodeDefId.includes('ceil') ||
      nodeDefId.includes('round') ||
      nodeDefId.includes('fract') ||
      nodeDefId.includes('absval') ||
      nodeDefId.includes('sign') ||
      nodeDefId.includes('min') ||
      nodeDefId.includes('max') ||
      nodeDefId.includes('clamp') ||
      nodeDefId.includes('normalize') ||
      nodeDefId.includes('magnitude') ||
      nodeDefId.includes('distance') ||
      nodeDefId.includes('dotproduct') ||
      nodeDefId.includes('crossproduct')
    ) {
      return 'Math';
    }

    // Matrix Operations
    if (
      nodeDefId.includes('matrix') ||
      nodeDefId.includes('transform') ||
      nodeDefId.includes('transpose') ||
      nodeDefId.includes('determinant') ||
      nodeDefId.includes('invert') ||
      nodeDefId.includes('rotate') ||
      nodeDefId.includes('UsdTransform2d')
    ) {
      return 'Transform';
    }

    // Constants and Inputs
    if (
      nodeDefId.includes('constant') ||
      nodeDefId.includes('ramp') ||
      nodeDefId.includes('split')
    ) {
      return 'Input';
    }

    // Conditional and Logic
    if (
      nodeDefId.includes('if') ||
      nodeDefId.includes('switch') ||
      nodeDefId.includes('logical') ||
      nodeDefId.includes('mix') ||
      nodeDefId.includes('inside') ||
      nodeDefId.includes('outside')
    ) {
      return 'Conditional';
    }

    // Color Operations
    if (
      nodeDefId.includes('plus') ||
      nodeDefId.includes('minus') ||
      nodeDefId.includes('difference') ||
      nodeDefId.includes('burn') ||
      nodeDefId.includes('dodge') ||
      nodeDefId.includes('screen') ||
      nodeDefId.includes('overlay') ||
      nodeDefId.includes('over') ||
      nodeDefId.includes('luminance') ||
      nodeDefId.includes('rgbtohsv') ||
      nodeDefId.includes('hsvtorgb') ||
      nodeDefId.includes('contrast') ||
      nodeDefId.includes('range') ||
      nodeDefId.includes('hsvadjust') ||
      nodeDefId.includes('saturate') ||
      nodeDefId.includes('colorcorrect') ||
      nodeDefId.includes('premult') ||
      nodeDefId.includes('unpremult')
    ) {
      return 'Color';
    }

    // Type Conversion
    if (
      nodeDefId.includes('convert') ||
      nodeDefId.includes('combine') ||
      nodeDefId.includes('extract') ||
      nodeDefId.includes('separate') ||
      nodeDefId.includes('creatematrix')
    ) {
      return 'Conversion';
    }

    // Color Space Conversion
    if (
      nodeDefId.includes('rec709') ||
      nodeDefId.includes('srgb') ||
      nodeDefId.includes('acescg') ||
      nodeDefId.includes('adobergb') ||
      nodeDefId.includes('displayp3') ||
      nodeDefId.includes('g18') ||
      nodeDefId.includes('g22')
    ) {
      return 'Color Space';
    }

    // Utilities
    if (
      nodeDefId.includes('blur') ||
      nodeDefId.includes('heighttonormal') ||
      nodeDefId.includes('normalmap') ||
      nodeDefId.includes('bump') ||
      nodeDefId.includes('reflect') ||
      nodeDefId.includes('refract') ||
      nodeDefId.includes('remap') ||
      nodeDefId.includes('smoothstep') ||
      nodeDefId.includes('trianglewave') ||
      nodeDefId.includes('place2d') ||
      nodeDefId.includes('frame') ||
      nodeDefId.includes('time') ||
      nodeDefId.includes('blackbody') ||
      nodeDefId.includes('artistic_ior') ||
      nodeDefId.includes('roughness') ||
      nodeDefId.includes('glossiness') ||
      nodeDefId.includes('gooch') ||
      nodeDefId.includes('oren_nayar') ||
      nodeDefId.includes('burley') ||
      nodeDefId.includes('dot_')
    ) {
      return 'Utility';
    }

    // Default category
    return 'Other';
  }
}
