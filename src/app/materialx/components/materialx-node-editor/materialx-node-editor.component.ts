// node-editor.component.ts
import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  ViewChild,
  ElementRef,
  HostListener,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { debounceTime, Subject, takeUntil } from 'rxjs';
import {
  CdkDrag,
  CdkDragEnd,
  CdkDragHandle,
  CdkDragStart,
} from '@angular/cdk/drag-drop';
import { GraphModelService } from '@app/materialx/services/graph-model.service';
import { NodePaletteService } from '@app/materialx/services/node-palette.service';
import {
  CategoryState,
  GraphNode,
  NodeDefinition,
  NodeGraph,
  ViewportState,
} from '@app/materialx/interfaces/materialx.types';
import { NodeInteractionService } from '@app/materialx/services/node-interaction.service';
import { SearchBarComponent } from '@components/search-bar/search-bar.component';
import { MaterialNodeComponent } from '@app/materialx/components/materialx-node-editor/material-node/material-node.component';
import { VisibilityService } from '@services/visibility-service';
import { ObjectSelectionService } from '@services/object-selection.service';
import * as THREE from 'three';
import { ShaderBallComponent } from '@app/materialx/components/materialx-node-editor/shader-ball/shader-ball.component';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  tablerBinaryTree,
  tablerBrandStackshare,
  tablerCrystalBall,
  tablerLayoutSidebarLeftCollapse,
  tablerLayoutSidebarLeftExpand,
  tablerSphere,
  tablerFileTypeXml,
  tablerListTree,
  tablerZoomReset,
  tablerDragDrop,
  tablerDragDrop2,
  tablerX,
  tablerHdr,
  tablerBlendMode,
} from '@ng-icons/tabler-icons';
import { PanelTabsComponent } from '@shared/panel/components/panel-tabs.component';
import { PanelTab } from '@shared/panel/panel.types';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { MaterialAssignmentService } from '@app/materialx/services/graph/material-assignment.service';
import { SceneCoreService } from '@services/scene-core.service';

@Component({
  selector: 'app-node-editor',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SearchBarComponent,
    CdkDrag,
    MaterialNodeComponent,
    CdkDragHandle,
    ShaderBallComponent,
    NgIcon,
    PanelTabsComponent,
  ],
  viewProviders: [
    provideIcons({
      tablerCrystalBall,
      tablerLayoutSidebarLeftCollapse,
      tablerLayoutSidebarLeftExpand,
      tablerSphere,
      tablerBrandStackshare,
      tablerBinaryTree,
      tablerFileTypeXml,
      tablerListTree,
      tablerZoomReset,
      tablerDragDrop,
      tablerDragDrop2,
      tablerX,
      tablerHdr,
      tablerBlendMode,
    }),
  ],
  templateUrl: 'materialx-node-editor.component.html',
})
export class NodeEditorComponent implements OnInit, OnDestroy {
  @ViewChild('graphContainer', { static: true })
  graphContainer!: ElementRef<HTMLDivElement>;
  currentObject!: THREE.Mesh;

  private readonly graphModelService = inject(GraphModelService);
  private readonly nodePaletteService = inject(NodePaletteService);
  private readonly nodeInteractionService = inject(NodeInteractionService);
  private readonly visibilityService = inject(VisibilityService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly materialAssignmentService = inject(
    MaterialAssignmentService,
  );

  private destroy$ = new Subject<void>();
  private resizeObserver?: ResizeObserver;
  private resizeDebounceTimer?: any;

  // State
  graph: NodeGraph | null = null;
  graphNodes: GraphNode[] = [];
  connections: any[] = [];
  categories: CategoryState[] = [];
  searchQuery = '';
  allCategoriesExpanded = false;
  selectedConnectionId: string | null = null;

  // Viewport and interaction
  viewport: ViewportState = { zoom: 1, panX: 0, panY: 0 };
  containerSize = { width: 1000, height: 600 };
  isConnecting = false;
  connectionStart: any = null;
  connectionPreview: any = null;
  private connectionPaths = new Map<string, string>();
  private updatePathsSubject = new Subject<void>();

  // Drag state
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private animationFrameId?: number;
  private animationId?: number;
  private lastViewportState: string = '';
  private pathUpdatePending = false;

  ngOnInit(): void {
    this.setupSubscriptions();
    this.updateContainerSize();
    this.nodePaletteService.initializeNodeDefinitions();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.updateContainerSize();
        this.updateConnectionPaths();
      });
      this.resizeObserver.observe(this.graphContainer.nativeElement);
    }
  }

  private setupSubscriptions(): void {
    this.objectSelectionService
      .getLastSelectedObject$()
      .pipe(takeUntil(this.destroy$))
      .subscribe((selectedObject) => {
        if (
          selectedObject &&
          !(selectedObject instanceof THREE.DirectionalLightHelper)
        ) {
          if (this.graphModelService.switchToObjectGraph(selectedObject.uuid)) {
            this.currentObject = selectedObject as THREE.Mesh;
            this.objectSelectionService.getMaterialRequiredAttributes(
              this.currentObject,
            );
            this.switchMaterialAtShaderBall(this.currentObject);
          }
        } else {
          this.currentObject = this.graphModelService.createShaderBallProxy();
          this.graphModelService.switchToObjectGraph('shaderball_default');
        }
      });

    this.graphModelService.graph$
      .pipe(takeUntil(this.destroy$))
      .subscribe((graph) => {
        this.graph = graph;
        this.graphNodes = Array.from(graph.nodes.values());
        this.connections = Array.from(graph.connections.values());
        this.updateConnectionPaths();
      });

    this.nodePaletteService.nodeDefs$
      .pipe(takeUntil(this.destroy$))
      .subscribe((nodeDefs) => {
        this.updateCategories(nodeDefs);
      });

    this.updatePathsSubject
      .pipe(debounceTime(16), takeUntil(this.destroy$))
      .subscribe(() => {
        const currentViewportState = `${this.viewport.zoom}-${this.viewport.panX}-${this.viewport.panY}`;
        if (
          currentViewportState !== this.lastViewportState &&
          !this.pathUpdatePending
        ) {
          this.pathUpdatePending = true;
          this.lastViewportState = currentViewportState;
          this.updateConnectionPaths();
          setTimeout(() => {
            this.pathUpdatePending = false;
          }, 16);
        }
      });
  }

  get toolbarTabs(): PanelTab[] {
    return [
      {
        id: 'blendMode',
        iconName: 'tablerBlendMode',
        noTheme: true,
        type: 'dropdown' as const,
        children: [
          {
            id: 'opaque',
            label: 'Opaque',
            action: () =>
              this.materialXShaderService.setBlendMode(
                'opaque',
                this.viewportShadingService.currentMode,
              ),
          },
          {
            id: 'alpha_blend',
            label: 'Alpha Blend',
            action: () =>
              this.materialXShaderService.setBlendMode(
                'alpha_blend',
                this.viewportShadingService.currentMode,
              ),
          },
          {
            id: 'alpha_clip',
            label: 'Alpha Clip',
            action: () =>
              this.materialXShaderService.setBlendMode(
                'alpha_clip',
                this.viewportShadingService.currentMode,
              ),
          },
          {
            id: 'alpha_hashed',
            label: 'Alpha Hashed',
            action: () =>
              this.materialXShaderService.setBlendMode(
                'alpha_hashed',
                this.viewportShadingService.currentMode,
              ),
          },
          {
            id: 'additive',
            label: 'Additive',
            action: () =>
              this.materialXShaderService.setBlendMode(
                'additive',
                this.viewportShadingService.currentMode,
              ),
          },
          {
            id: 'multiply',
            label: 'Multiply',
            action: () =>
              this.materialXShaderService.setBlendMode(
                'multiply',
                this.viewportShadingService.currentMode,
              ),
          },
        ],
      },
      {
        id: 'export',
        iconName: 'tablerFileTypeXml',
        noTheme: true,
        type: 'dropdown' as const,
        children: [
          {
            id: 'importCurrent',
            label: 'Import xml to current graph',
            action: () => this.importMaterialX(true),
          },
          {
            id: 'exportAll',
            label: 'Export complete xml',
            action: () => this.exportMaterialX(true),
          },
          {
            id: 'exportCurrent',
            label: 'Export current graph xml',
            action: () => this.exportMaterialX(false),
          },
        ],
      },
      {
        id: 'hdr',
        iconName: 'tablerHdr',
        noTheme: true,
        type: 'dropdown' as const,
        children: [
          {
            id: 'toggleHDR',
            label: 'Toggle HDRI',
            action: () =>
              this.toggleVisibility(this.workspace.nodeEditor.showHDRI),
          },
          {
            id: 'defaultHDRI',
            label: 'Use default HDRI',
            action: () => this.materialXShaderService.useDefaultHDRI(),
          },
          {
            id: 'importHDRI',
            label: 'Import HDRI',
            action: () => this.materialXShaderService.importHDRI(),
          },
        ],
      },
    ];
  }

  get getAvailableMaterials() {
    return Array.from(this.materialXShaderService.materialXCache.entries()).map(
      ([name, material]) => ({ name, material }),
    );
  }

  onMaterialSelect(materialName: string): void {
    if (!this.currentObject || !materialName) return;

    const material =
      this.materialXShaderService.materialXCache.get(materialName);
    if (!material) return;

    const currentMode = this.viewportShadingService.currentMode;

    if (currentMode === 'material') {
      if (this.currentObject.material) {
        this.materialXShaderService.disposeMaterial(this.currentObject);
      }

      this.currentObject.material = material.clone();
      this.currentObject.material.needsUpdate = true;
    }

    this.currentObject.userData['MaterialX'] = material;

    const shaderBall = this.materialXShaderService.shaderBall;
    if (shaderBall) {
      if (shaderBall.material) {
        this.materialXShaderService.disposeMaterial(shaderBall);
      }

      shaderBall.material = material.clone();
      shaderBall.userData['MaterialX'] = material;
      shaderBall.material.needsUpdate = true;
    }

    const [assignName, geomName] =
      this.materialAssignmentService.createAssignNameAndGeomName(
        this.currentObject,
      );

    this.materialXShaderService.setAssignMaterial(
      assignName,
      geomName,
      materialName,
    );
  }

  getCurrentMaterialName(): string {
    if (!this.currentObject) return '';

    const [assignName] =
      this.materialAssignmentService.createAssignNameAndGeomName(
        this.currentObject,
      );

    const doc = this.materialXShaderService['materialXWasmService'].getDocument;
    const materialAssign = this.materialXShaderService.getAssignMaterial(
      doc,
      assignName,
    );

    return materialAssign ? materialAssign.getMaterial() : '';
  }

  importMaterialX(importToCurrent: boolean = false): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.mtlx,.xml';

    input.onchange = (e: any) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (event: any) => {
        const xmlContent = event.target.result;

        if (importToCurrent) {
          await this.graphModelService.importMaterialXToCurrentGraph(
            xmlContent,
          );
        }
        // Add else case for full document import if needed later
      };

      reader.readAsText(file);
    };

    input.click();
  }

  switchMaterialAtShaderBall(mesh: THREE.Mesh): void {
    if (mesh && this.materialXShaderService.shaderBall) {
      this.materialXShaderService.setCurrentMesh(mesh);
    }
  }

  public switchToShaderBall(): void {
    this.currentObject = this.graphModelService.createShaderBallProxy();
    this.graphModelService.switchToObjectGraph('shaderball_default');
  }

  public get currentId(): string | null {
    return this.graphModelService.currentObjectUuid;
  }

  get currentSubgraphName(): string {
    if (this.isInSubgraph && this.graph) {
      return this.graph.name.replace('Subgraph - ', '');
    }
    return '';
  }

  createCustomNodeGraph(): void {
    if (!this.currentObject || this.isInSubgraph) return;

    const nodeId = this.nodeInteractionService.createCustomNodeGraph(
      this.currentObject,
    );
    if (nodeId) {
      this.graphModelService.selectNode(nodeId);
    }
  }

  autoArrangeNodes(): void {
    if (!this.graph || this.graph.nodes.size === 0) return;

    // Use the MaterialX service to arrange nodes
    const nodes = Array.from(this.graph.nodes.values());
    this.nodeInteractionService.autoArrangeNodes(nodes);

    // Update connection paths after arrangement
    setTimeout(() => {
      this.updateConnectionPaths();
    }, 0);
  }

  public get isInSubgraph(): boolean {
    return this.graphModelService.isInSubgraph;
  }

  onMaterialToggle(event: { nodeId: string; activate: boolean }): void {
    const [assignName, geomName] =
      this.graphModelService.createAssignNameAndGeomName(this.currentObject);

    if (event.activate) {
      // Activate this material (deactivates others automatically)
      this.graphModelService.assignMaterialToGeometry(
        this.currentObject,
        assignName,
        geomName,
        event.nodeId,
      );
    } else {
      // Deactivate - go back to default
      this.graphModelService.assignMaterialToGeometry(
        this.currentObject,
        assignName,
        geomName,
        'M_Default',
      );
    }
    this.graphNodes = Array.from(this.graph!.nodes.values());
  }

  public updateConnectionPaths(): void {
    if (!this.graph || this.connections.length === 0) {
      this.connectionPaths.clear();
      return;
    }

    // Cancel any pending frame request
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }

    // Only update if viewport or nodes have actually changed
    this.animationFrameId = requestAnimationFrame(() => {
      const newPaths = new Map<string, string>();
      let hasChanges = false;

      for (const connection of this.connections) {
        const path = this.calculateBezierPath(connection);
        if (path) {
          const existingPath = this.connectionPaths.get(connection.id);
          if (existingPath !== path) {
            hasChanges = true;
          }
          newPaths.set(connection.id, path);
        }
      }

      // Only update if paths actually changed
      if (hasChanges || this.connectionPaths.size !== newPaths.size) {
        this.connectionPaths = newPaths;
      }
    });
  }

  getConnectionPath(connectionId: string): string {
    return this.connectionPaths.get(connectionId) || '';
  }

  private updateCategories(nodeDefs: NodeDefinition[]): void {
    const categoryMap = new Map<string, NodeDefinition[]>();

    nodeDefs.forEach((node) => {
      if (!categoryMap.has(node.category)) {
        categoryMap.set(node.category, []);
      }
      categoryMap.get(node.category)!.push(node);
    });

    const existingStates = new Map(
      this.categories.map((cat) => [cat.name, cat.expanded]),
    );

    this.categories = Array.from(categoryMap.entries())
      .map(([name, nodes]) => ({
        name,
        nodes: nodes.sort((a, b) => a.name.localeCompare(b.name)),
        expanded: existingStates.get(name) ?? false,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  toggleCategory(categoryName: string): void {
    const category = this.categories.find((cat) => cat.name === categoryName);
    if (category) {
      category.expanded = !category.expanded;
    }
  }

  toggleAllCategories(): void {
    if (!this.visibilityService.isVisible(this.workspace.nodeEditor.sideBar)) {
      this.visibilityService.toggle(this.workspace.nodeEditor.sideBar);
    }
    const newState = !this.allCategoriesExpanded;
    this.categories.forEach((category) => (category.expanded = newState));
    this.allCategoriesExpanded = newState;
  }

  onSearchChange(): void {
    if (this.searchQuery.trim()) {
      const filtered = this.nodePaletteService.searchNodes(this.searchQuery);
      this.updateCategories(filtered);
      this.categories.forEach((category) => (category.expanded = true));
    } else {
      this.updateCategories(this.nodePaletteService.nodeDefs);
    }
  }

  // For HTML5 drag events (palette items)
  onNodeDragStart(event: DragEvent, nodeDef: NodeDefinition): void {
    event.dataTransfer!.setData(
      'application/node-def',
      JSON.stringify(nodeDef),
    );
    event.dataTransfer!.effectAllowed = 'copy';
  }

  // For CDK drag events (existing nodes in canvas)
  onExistingNodeDragStart(event: CdkDragStart): void {
    const node = event.source.data as GraphNode;
    this.nodeInteractionService.startNodeDrag(
      { clientX: 0, clientY: 0 } as MouseEvent,
      node.id,
    );
  }

  onExistingNodeDragEnd(event: CdkDragEnd): void {
    const node = event.source.data as GraphNode;
    this.nodeInteractionService.stopNodeDrag();
  }

  onCanvasDragOver(event: DragEvent): void {
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'copy';
  }

  onCanvasDrop(event: DragEvent): void {
    event.preventDefault();

    const nodeDefData = event.dataTransfer!.getData('application/node-def');
    if (!nodeDefData) return;

    try {
      const nodeDef: NodeDefinition = JSON.parse(nodeDefData);
      const rect = this.graphContainer.nativeElement.getBoundingClientRect();
      const worldPos = this.screenToWorld(
        event.clientX - rect.left,
        event.clientY - rect.top,
      );

      this.nodeInteractionService.addNodeFromDrop(nodeDef, worldPos);
    } catch (error) {
      console.error('Failed to parse dropped node definition:', error);
    }
  }

  onWheel(event: WheelEvent): void {
    if (event.shiftKey) {
      event.preventDefault();
      this.handleZoom(event);
    }
  }

  private handleZoom(event: WheelEvent): void {
    const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1;
    const oldZoom = this.viewport.zoom;
    const newZoom = Math.max(
      0.1,
      Math.min(3.0, this.viewport.zoom * zoomFactor),
    );

    // Adjust pan to keep the same content centered
    const zoomRatio = newZoom / oldZoom;
    this.viewport.panX = this.viewport.panX * zoomRatio;
    this.viewport.panY = this.viewport.panY * zoomRatio;
    this.viewport.zoom = newZoom;
    setTimeout(() => {
      this.updateConnectionPaths();
    }, 0);
  }

  onCanvasMouseDown(event: MouseEvent): void {
    this.selectedConnectionId = null;

    // Use right mouse button (button 2) for panning
    if (event.button === 2) {
      event.preventDefault();
      // Only start panning if not clicking on a node
      this.isPanning = true;
      this.panStartX = event.clientX;
      this.panStartY = event.clientY;
      this.graphContainer.nativeElement.style.cursor = 'grabbing';
    }
  }

  onCanvasContextMenu(event: MouseEvent): void {
    event.preventDefault();
  }

  onCanvasMouseMove(event: MouseEvent): void {
    if (this.isPanning) {
      const deltaX = event.clientX - this.panStartX;
      const deltaY = event.clientY - this.panStartY;

      this.viewport.panX += deltaX;
      this.viewport.panY += deltaY;

      this.panStartX = event.clientX;
      this.panStartY = event.clientY;
      this.updateConnectionPaths();
    }

    // Update connection preview during drag (including disconnect-reconnect)
    if (this.isConnecting && this.connectionStart) {
      const rect = this.graphContainer.nativeElement.getBoundingClientRect();
      const mousePos = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };

      this.connectionPreview = {
        path: this.createPreviewPath(this.connectionStart, mousePos),
        color: this.getConnectionColor(this.connectionStart.socketType),
      };
    }
  }

  onSocketMouseUp(event: any): void {
    if (
      this.isConnecting &&
      this.connectionStart &&
      event.type !== this.connectionStart.type
    ) {
      // Attempt to create connection using nodeInteractionServiceService
      const success = this.nodeInteractionService.finishConnection(
        this.currentObject,
        event.nodeId,
        event.socketId,
        event.type,
      );
    }

    // Reset connection state
    this.isConnecting = false;
    this.connectionStart = null;
    this.connectionPreview = null;
  }

  onCanvasMouseUp(event: MouseEvent): void {
    if (this.isPanning && event.button === 2) {
      this.isPanning = false;
      this.graphContainer.nativeElement.style.cursor = 'default';
    }

    if (this.isConnecting && event.button === 0) {
      this.nodeInteractionService.cancelConnection();
      this.isConnecting = false;
      this.connectionStart = null;
      this.connectionPreview = null;
    }
  }

  private screenToWorld(
    screenX: number,
    screenY: number,
  ): { x: number; y: number } {
    return {
      x: (screenX - this.viewport.panX) / this.viewport.zoom,
      y: (screenY - this.viewport.panY) / this.viewport.zoom,
    };
  }

  resetViewport(): void {
    this.viewport = { zoom: 1, panX: 0, panY: 0 };
    this.updateContainerSize();
    this.animationId = requestAnimationFrame(() => {
      this.updateConnectionPaths();
      if (this.resizeObserver) {
        this.resizeObserver.disconnect();
        this.resizeObserver.observe(this.graphContainer.nativeElement);
      }
    });
  }

  private updateContainerSize(): void {
    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    this.containerSize = { width: rect.width, height: rect.height };
  }

  private getSocketWorldPosition(
    nodeId: string,
    socketId: string,
    type: 'input' | 'output',
  ): { x: number; y: number } | null {
    // Find the node element using a more reliable selector
    const nodeElements = Array.from(
      document.querySelectorAll('app-material-node'),
    );
    let targetNodeElement: Element | null = null;

    // Find the correct node element
    for (const nodeEl of nodeElements) {
      const nodeIdAttr = nodeEl.getAttribute('data-node-id');
      if (nodeIdAttr === nodeId) {
        targetNodeElement = nodeEl;
        break;
      }
    }

    if (!targetNodeElement) {
      return null;
    }

    // Find the socket element using the data attributes we added
    const socketElement = targetNodeElement.querySelector(
      `div[data-socket-id="${socketId}"][data-socket-type="${type}"]`,
    ) as HTMLElement;

    if (!socketElement) {
      return null;
    }

    const rect = socketElement.getBoundingClientRect();
    const containerRect =
      this.graphContainer.nativeElement.getBoundingClientRect();

    // Get center of socket in screen coordinates
    const screenX = rect.left + rect.width / 2 - containerRect.left;
    const screenY = rect.top + rect.height / 2 - containerRect.top;

    // Convert to world coordinates (account for viewport transform)
    return {
      x: (screenX - this.viewport.panX) / this.viewport.zoom,
      y: (screenY - this.viewport.panY) / this.viewport.zoom,
    };
  }

  calculateBezierPath(connection: any): string {
    const startPos = this.getSocketWorldPosition(
      connection.fromNodeId,
      connection.fromOutputId,
      'output',
    );
    const endPos = this.getSocketWorldPosition(
      connection.toNodeId,
      connection.toInputId,
      'input',
    );

    if (!startPos || !endPos) return '';

    // Apply viewport transform back to screen space for SVG
    const x1 = startPos.x * this.viewport.zoom + this.viewport.panX;
    const y1 = startPos.y * this.viewport.zoom + this.viewport.panY;
    const x2 = endPos.x * this.viewport.zoom + this.viewport.panX;
    const y2 = endPos.y * this.viewport.zoom + this.viewport.panY;

    // Same control point logic as canvas
    const distance = Math.abs(x2 - x1);
    const cp1x = x1 + Math.min(distance * 0.5, 100);
    const cp1y = y1;
    const cp2x = x2 - Math.min(distance * 0.5, 100);
    const cp2y = y2;

    return `M ${x1} ${y1} C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${x2} ${y2}`;
  }

  private isPointNearSVGBezier(
    px: number,
    py: number,
    connection: any,
    tolerance: number = 15,
  ): boolean {
    const fromNode = this.graph?.nodes.get(connection.fromNodeId);
    const toNode = this.graph?.nodes.get(connection.toNodeId);

    if (!fromNode || !toNode) return false;

    const fromOutput = fromNode.outputs.find(
      (o) => o.id === connection.fromOutputId,
    );
    const toInput = toNode.inputs.find((i) => i.id === connection.toInputId);

    if (!fromOutput || !toInput) return false;

    const fromOutputIndex = fromNode.outputs.indexOf(fromOutput);
    const toInputIndex = toNode.inputs.indexOf(toInput);

    const NODE_WIDTH = 200;
    const HEADER_HEIGHT = 60;
    const SOCKET_HEIGHT = 24;

    const startX = fromNode.position.x + NODE_WIDTH;
    const startY =
      fromNode.position.y + HEADER_HEIGHT + fromOutputIndex * SOCKET_HEIGHT;
    const endX = toNode.position.x;
    const endY =
      toNode.position.y + HEADER_HEIGHT + toInputIndex * SOCKET_HEIGHT;

    // Sample points along the bezier curve and check distance
    const distance = Math.abs(endX - startX);
    const cp1x = startX + Math.min(distance * 0.5, 100);
    const cp1y = startY;
    const cp2x = endX - Math.min(distance * 0.5, 100);
    const cp2y = endY;

    // Check multiple points along the curve
    for (let t = 0; t <= 1; t += 0.05) {
      const x =
        Math.pow(1 - t, 3) * startX +
        3 * Math.pow(1 - t, 2) * t * cp1x +
        3 * (1 - t) * Math.pow(t, 2) * cp2x +
        Math.pow(t, 3) * endX;

      const y =
        Math.pow(1 - t, 3) * startY +
        3 * Math.pow(1 - t, 2) * t * cp1y +
        3 * (1 - t) * Math.pow(t, 2) * cp2y +
        Math.pow(t, 3) * endY;

      const dist = Math.sqrt(Math.pow(px - x, 2) + Math.pow(py - y, 2));
      if (dist <= tolerance) return true;
    }

    return false;
  }
  isConnectionSelected(connectionId: string): boolean {
    return this.selectedConnectionId === connectionId;
  }

  onConnectionClick(event: MouseEvent, connectionId: string): void {
    event.stopPropagation();

    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    const clickX =
      (event.clientX - rect.left - this.viewport.panX) / this.viewport.zoom;
    const clickY =
      (event.clientY - rect.top - this.viewport.panY) / this.viewport.zoom;

    const connection = this.connections.find((c) => c.id === connectionId);
    if (connection && this.isPointNearSVGBezier(clickX, clickY, connection)) {
      this.selectedConnectionId =
        this.selectedConnectionId === connectionId ? null : connectionId;
    }
  }

  onConnectionDelete(connectionId: string): void {
    this.nodeInteractionService.disconnectConnection(
      this.currentObject,
      connectionId,
    );
    this.selectedConnectionId = null;
  }

  onNodeSelect(nodeId: string): void {
    this.graphModelService.selectNode(nodeId);
  }

  onNodeDelete(nodeId: string): void {
    this.nodeInteractionService.deleteNode(this.currentObject, nodeId);
  }

  onNodeDragMove(event: any): void {
    const rect = this.graphContainer.nativeElement.getBoundingClientRect();

    // Get the current mouse position in screen coordinates
    const screenX = event.pointerPosition.x - rect.left;
    const screenY = event.pointerPosition.y - rect.top;

    // Convert to world coordinates
    const worldX = (screenX - this.viewport.panX) / this.viewport.zoom;
    const worldY = (screenY - this.viewport.panY) / this.viewport.zoom;

    // Center the node on the cursor
    const nodeWidth = 200;
    const nodeHeight = 100;

    const centeredWorldPos = {
      x: worldX - nodeWidth / 2,
      y: worldY - nodeHeight / 2,
    };

    // Update the node position directly
    this.graphModelService.updateNodePosition(
      event.source.data.id,
      centeredWorldPos,
    );

    // Important: Reset the CDK transform to prevent double transformation
    event.source._dragRef.reset();

    this.updateConnectionPaths();
  }

  onSocketMouseDown(event: any): void {
    // Handle disconnect case
    if (event.type === 'disconnect' && event.connectionId) {
      // Find the connection to get the source socket info
      const connection = this.connections.find(
        (c) => c.id === event.connectionId,
      );
      if (connection) {
        // Disconnect the connection
        this.nodeInteractionService.disconnectConnection(
          this.currentObject,
          event.connectionId,
        );

        // Find the source output socket to start connection from there
        const sourceNode = this.graphNodes.find(
          (n) => n.id === connection.fromNodeId,
        );
        const sourceOutput = sourceNode?.outputs.find(
          (o) => o.id === connection.fromOutputId,
        );

        if (sourceNode && sourceOutput) {
          // Get the source socket position
          const sourceSocketPos = this.getSocketWorldPosition(
            connection.fromNodeId,
            connection.fromOutputId,
            'output',
          );

          if (sourceSocketPos) {
            // Convert world position to screen position for preview
            const screenPos = {
              x: sourceSocketPos.x * this.viewport.zoom + this.viewport.panX,
              y: sourceSocketPos.y * this.viewport.zoom + this.viewport.panY,
            };

            // Start connection from the source output
            this.isConnecting = true;
            this.connectionStart = {
              nodeId: connection.fromNodeId,
              socketId: connection.fromOutputId,
              socketType: connection.type,
              type: 'output',
              socketPos: screenPos,
            };

            // Initialize connection preview
            this.connectionPreview = {
              path: this.createPreviewPath(this.connectionStart, screenPos),
              color: this.getConnectionColor(connection.type),
            };

            this.nodeInteractionService.startConnection(
              connection.fromNodeId,
              connection.fromOutputId,
              connection.type,
              'output',
              screenPos,
            );
          }
        }
      }
      return;
    }

    // Original connection logic
    if (!event.socketPos) return;

    this.isConnecting = true;
    this.connectionStart = event;

    this.nodeInteractionService.startConnection(
      event.nodeId,
      event.socketId,
      event.socketType,
      event.type,
      event.socketPos,
    );
  }

  onSocketMouseEnter(event: any): void {
    if (this.isConnecting && this.connectionStart && event.socketPos) {
      // Check if this is a valid connection target
      if (this.canConnectToSocket(event)) {
        // Update connection preview
        this.connectionPreview = {
          path: this.createPreviewPath(this.connectionStart, event.socketPos),
          color: this.getConnectionColor(this.connectionStart.socketType),
        };
      }
    }
  }

  onSocketMouseLeave(event: any): void {
    if (this.isConnecting && this.connectionPreview) {
      // Clear connection preview when leaving a socket
      this.connectionPreview = null;
    }
  }

  private canConnectToSocket(targetEvent: any): boolean {
    if (!this.connectionStart) return false;

    const start = this.connectionStart;

    // Can't connect to same node
    if (start.nodeId === targetEvent.nodeId) return false;

    // Can't connect same types (input to input, output to output)
    if (start.type === targetEvent.type) return false;

    // Check type compatibility
    return (
      start.socketType === targetEvent.socketType ||
      this.isTypeCompatible(start.socketType, targetEvent.socketType)
    );
  }

  private isTypeCompatible(fromType: string, toType: string): boolean {
    const compatibilityMap: Record<string, string[]> = {
      float: ['color3', 'vector3'],
      color3: ['vector3'],
      vector3: ['color3'],
    };

    return compatibilityMap[fromType]?.includes(toType) || false;
  }

  private createPreviewPath(start: any, end: { x: number; y: number }): string {
    // Get the real socket position from DOM
    const startPos = this.getSocketWorldPosition(
      start.nodeId,
      start.socketId,
      start.type,
    );

    if (!startPos) {
      // Fallback if DOM method fails
      return `M 0 0 L ${end.x} ${end.y}`;
    }

    // Convert world coordinates to screen coordinates for SVG
    const startX = startPos.x * this.viewport.zoom + this.viewport.panX;
    const startY = startPos.y * this.viewport.zoom + this.viewport.panY;

    // End position is already in screen coordinates from mouse position
    const endX = end.x;
    const endY = end.y;

    // Create smooth bezier curve preview
    const distance = Math.abs(endX - startX);
    const controlOffset = Math.min(distance * 0.5, 100);

    const cp1x = startX + controlOffset;
    const cp1y = startY;
    const cp2x = endX - controlOffset;
    const cp2y = endY;

    return `M ${startX} ${startY} C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${endX} ${endY}`;
  }

  getConnectionColor(type: string): string {
    const colors: Record<string, string> = {
      // Scalars
      boolean: '#FC7753',
      integer: '#689F38',
      float: '#A0A0A0',

      // Colors
      color3: '#FFC107',
      color4: '#FF9800',

      // Vectors
      vector2: '#42A5F5',
      vector3: '#1976D2',
      vector4: '#3F51B5',

      // Matrices
      matrix33: '#7B1FA2',
      matrix44: '#4A148C',

      // Strings
      string: '#00ACC1',
      filename: '#0097A7',

      // Shaders
      BSDF: '#E91E63',
      EDF: '#FF5722',
      surfaceshader: '#4CAF50',
      material: '#F44336',
    };

    return colors[type] || '#6b7280';
  }

  exportMaterialX(exportAll?: boolean): void {
    this.graphModelService.exportMaterialXDocument(exportAll);
  }

  onInputValueChange(event: any): void {
    this.graphModelService.updateUniformValueDirectly(
      this.currentObject,
      event.nodeId,
      event.inputName,
      event.value,
      event.inputType,
    );
  }

  @HostListener('document:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    // Handle Tab key for entering subgraph
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey) {
      if (this.graph?.selectedNodes.size === 1) {
        const selectedNodeId = Array.from(this.graph.selectedNodes)[0];
        const selectedNode = this.graphNodes.find(
          (n) => n.id === selectedNodeId,
        );

        if (selectedNode && selectedNode.category === 'nodegraph') {
          event.preventDefault();
          const success = this.graphModelService.enterSubgraph(selectedNodeId);
        }
      }
    }

    // Handle Escape key for exiting subgraph
    if (event.key === 'Escape') {
      // First try to exit subgraph
      const exitedSubgraph = this.graphModelService.exitSubgraph();

      if (!exitedSubgraph) {
        // If not in subgraph, handle other escape actions
        this.selectedConnectionId = null;
        if (this.isConnecting) {
          this.isConnecting = false;
          this.connectionStart = null;
          this.connectionPreview = null;
        }
      }
    }

    // Existing key handlers for Delete/Backspace
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (this.selectedConnectionId) {
        this.onConnectionDelete(this.selectedConnectionId);
        event.preventDefault();
      }
    }
  }

  toggleVisibility(id: string): void {
    this.visibilityService.toggle(id);
  }

  public get workspace(): any {
    return this.visibilityService.visible.workspace;
  }

  public isVisible$(type: string) {
    return this.visibilityService.visibility$(type);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = undefined;
    }
    if (this.resizeDebounceTimer) {
      clearTimeout(this.resizeDebounceTimer);
      this.resizeDebounceTimer = undefined;
    }
    this.connectionPaths.clear();

    this.connectionStart = null;
    this.connectionPreview = null;
    this.updatePathsSubject.complete();
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }

    this.lastViewportState = '';
    this.pathUpdatePending = false;
  }
}
