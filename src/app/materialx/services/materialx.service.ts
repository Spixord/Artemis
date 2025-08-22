import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, combineLatest } from 'rxjs';
import { map } from 'rxjs/operators';
import * as THREE from 'three';

import { MaterialXDocumentService } from './materialx-document.service';
import { MaterialXGraphService } from './materialx-graph.service';
import { MaterialXCodeGenService } from './materialx-codegen.service';
import { MaterialXNodeFactoryService } from './materialx-node-factory.service';
import {
  MaterialXDocument,
  MaterialXGraph,
  MaterialXNode,
} from '@app/materialx/interfaces/materialx.types';

export interface MaterialXState {
  document: MaterialXDocument | null;
  activeGraph: MaterialXGraph | null;
  selectedNodes: string[];
  isReady: boolean;
  errors: string[];
}

@Injectable({
  providedIn: 'root',
})
export class MaterialXService {
  private stateSubject = new BehaviorSubject<MaterialXState>({
    document: null,
    activeGraph: null,
    selectedNodes: [],
    isReady: false,
    errors: [],
  });

  state$ = this.stateSubject.asObservable();

  // Convenience observables
  document$ = this.state$.pipe(map((state) => state.document));
  activeGraph$ = this.state$.pipe(map((state) => state.activeGraph));
  selectedNodes$ = this.state$.pipe(map((state) => state.selectedNodes));
  isReady$ = this.state$.pipe(map((state) => state.isReady));
  errors$ = this.state$.pipe(map((state) => state.errors));

  constructor(
    private documentService: MaterialXDocumentService,
    private graphService: MaterialXGraphService,
    private codeGenService: MaterialXCodeGenService,
    private nodeFactory: MaterialXNodeFactoryService,
  ) {
    this.initialize();
  }

  async initialize(): Promise<void> {
    try {
      // Initialize MaterialX WASM module
      await this.codeGenService.initializeWASM();

      // Set up reactive subscriptions
      this.setupSubscriptions();

      // Create default document
      const defaultDoc =
        this.documentService.createDocument('Default Material');

      this.updateState({ isReady: true, errors: [] });

      console.log('MaterialX service initialized successfully');
    } catch (error) {
      console.error('Failed to initialize MaterialX service:', error);
      this.updateState({
        errors: [`Initialization failed: ${error}`],
        isReady: false,
      });
    }
  }

  // Document Operations
  createNewDocument(name: string = 'Untitled'): MaterialXDocument {
    const document = this.documentService.createDocument(name);
    this.setActiveGraph(document.graphs[0].id);
    return document;
  }

  async loadDocument(file: File): Promise<MaterialXDocument> {
    try {
      const document = await this.documentService.loadDocument(file);
      this.setActiveGraph(document.graphs[0].id);
      return document;
    } catch (error) {
      this.addError(`Failed to load document: ${error}`);
      throw error;
    }
  }

  exportDocument(format: 'mtlx' | 'json' = 'mtlx'): string {
    return this.documentService.exportDocument(format);
  }

  // Graph Operations
  setActiveGraph(graphId: string): void {
    const currentState = this.stateSubject.value;
    const document = currentState.document;

    if (!document) return;

    const graph = document.graphs.find((g) => g.id === graphId);
    if (graph) {
      this.graphService.setActiveGraph(graph);
    }
  }

  createGraph(name: string): string {
    const currentState = this.stateSubject.value;
    const document = currentState.document;

    if (!document) return '';

    const newGraph: MaterialXGraph = {
      id: `graph_${Date.now()}`,
      name,
      nodes: [],
      connections: [],
    };

    document.graphs.push(newGraph);
    this.documentService.updateGraph(newGraph.id, newGraph);

    return newGraph.id;
  }

  // Node Operations
  addNode(type: string, position?: { x: number; y: number }): MaterialXNode {
    try {
      const node = this.nodeFactory.createNode(type, position);
      this.graphService.addNode(node);
      return node;
    } catch (error) {
      this.addError(`Failed to add node: ${error}`);
      throw error;
    }
  }

  removeNode(nodeId: string): void {
    this.graphService.removeNode(nodeId);
  }

  updateNode(nodeId: string, updates: Partial<MaterialXNode>): void {
    this.graphService.updateNode(nodeId, updates);
  }

  connectNodes(
    sourceNodeId: string,
    sourceOutput: string,
    targetNodeId: string,
    targetInput: string,
  ): boolean {
    const connectionId = this.graphService.generateConnectionId();

    return this.graphService.addConnection({
      id: connectionId,
      sourceNodeId,
      sourceOutput,
      targetNodeId,
      targetInput,
    });
  }

  disconnectNodes(connectionId: string): void {
    this.graphService.removeConnection(connectionId);
  }

  selectNodes(nodeIds: string[]): void {
    this.graphService.selectNodes(nodeIds);
  }

  // Material Generation
  generateThreeJSMaterial(): THREE.ShaderMaterial | null {
    const currentState = this.stateSubject.value;
    const activeGraph = currentState.activeGraph;

    if (!activeGraph) return null;

    try {
      // Validate graph first
      const validation = this.codeGenService.validateGraph(activeGraph);
      if (!validation.isValid) {
        validation.errors.forEach((error) => this.addError(error));
        return null;
      }

      // Generate shaders
      const vertexShader = this.codeGenService.generateGLSL(
        activeGraph,
        'vertex',
      );
      const fragmentShader = this.codeGenService.generateGLSL(
        activeGraph,
        'fragment',
      );
      const uniforms = this.codeGenService.generateShaderUniforms(activeGraph);

      // Create Three.js ShaderMaterial
      const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms,
      });

      return material;
    } catch (error) {
      this.addError(`Failed to generate material: ${error}`);
      return null;
    }
  }

  // Utility Methods
  getAvailableNodeTypes(): string[] {
    return this.nodeFactory.getAvailableNodeTypes();
  }

  getNodesByCategory(): Record<string, string[]> {
    const nodeTypes = this.nodeFactory.getAvailableNodeTypes();
    const categories: Record<string, string[]> = {};

    nodeTypes.forEach((type) => {
      const definition = this.nodeFactory.getNodeDefinition(type);
      if (definition) {
        if (!categories[definition.category]) {
          categories[definition.category] = [];
        }
        categories[definition.category].push(type);
      }
    });

    return categories;
  }

  validateActiveGraph(): { isValid: boolean; errors: string[] } {
    const currentState = this.stateSubject.value;
    const activeGraph = currentState.activeGraph;

    if (!activeGraph) {
      return { isValid: false, errors: ['No active graph'] };
    }

    return this.codeGenService.validateGraph(activeGraph);
  }

  // Private Methods
  private setupSubscriptions(): void {
    // Combine all relevant observables to create the unified state
    combineLatest([
      this.documentService.document$,
      this.graphService.activeGraph$,
      this.graphService.selectedNodes$,
    ]).subscribe(([document, activeGraph, selectedNodes]) => {
      this.updateState({
        document,
        activeGraph,
        selectedNodes,
      });
    });
  }

  private updateState(updates: Partial<MaterialXState>): void {
    const currentState = this.stateSubject.value;
    this.stateSubject.next({ ...currentState, ...updates });
  }

  private addError(error: string): void {
    const currentState = this.stateSubject.value;
    const errors = [...currentState.errors, error];
    this.updateState({ errors });
  }

  clearErrors(): void {
    this.updateState({ errors: [] });
  }
}
