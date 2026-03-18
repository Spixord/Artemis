import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnInit, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GenericNodeEditorComponent } from '@core/domains/node-graph/components/generic-node-editor/generic-node-editor.component';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { VisibilityService } from '@services/visibility-service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBox, lucideSidebarClose, lucideSidebarOpen } from '@ng-icons/lucide';
import { filter, Observable, Subject, takeUntil } from 'rxjs';
import * as THREE from 'three';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { tablerBinaryTree, tablerDragDrop, tablerListTree, tablerZoomReset } from '@ng-icons/tabler-icons';
import { NodeGraph, ViewportState } from '@core/domains/node-graph/types/node-graph.types';
import { ContextMenuDirective } from '@directives/context-menu.directive';
import { GraphModelService } from '@core/domains/geometry/services/graph-model.service';
import { RendererService } from '@services/core/renderer.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { distinctUntilChanged } from 'rxjs/operators';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-geometry-node-editor',
  standalone: true,
  imports: [CommonModule, NgIcon, GenericNodeEditorComponent, ContextMenuDirective],
  viewProviders: [
    provideIcons({
      lucideSidebarClose,
      lucideSidebarOpen,
      tablerListTree,
      tablerZoomReset,
      tablerDragDrop,
      tablerBinaryTree,
      lucideBox,
    }),
  ],
  templateUrl: './geometry-node-editor.component.html',
})
export class GeometryNodeEditorComponent implements OnInit {
  searchQuery = '';
  currentObject!: THREE.Mesh;

  readonly genericEditor = viewChild(GenericNodeEditorComponent);

  private readonly domainRegistryService = inject(DomainRegistryService);
  private readonly visibilityService = inject(VisibilityService);
  private readonly graphModelService = inject(GraphModelService);
  private readonly rendererService = inject(RendererService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private destroy$ = new Subject<void>();

  private readonly cdr = inject(ChangeDetectorRef);

  get graph(): NodeGraph | null | undefined {
    return this.genericEditor()?.graph;
  }

  get viewport$(): Observable<ViewportState> | undefined {
    return this.genericEditor()?.viewport$;
  }

  get workspace(): any {
    return this.visibilityService.visible.workspace;
  }

  get currentId(): string | null {
    return this.graphModelService.currentObjectUuid;
  }

  ngOnInit(): void {
    // Switch domain and make sure the global geometry graph is initialized
    this.domainRegistryService.switchDomain('Geometry');
    this.graphCoreService.initializeGeometryGraph();

    // Whenever the graph changes, trigger change detection on THIS component
    // AND on the child editor so OnPush is satisfied without needing hover.
    this.graphModelService.graph$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.cdr.markForCheck();

      // Give Angular one tick to render the updated node DOM elements,
      // then tell the child editor to redraw its SVG connection lines.
      setTimeout(() => {
        this.genericEditor()?.updateConnectionPaths();
        // Also mark the child for check in case it is also OnPush
        this.genericEditor()?.markForCheck?.();
      }, 0);
    });

    // NOTE: We deliberately do NOT subscribe to objectSelectionService here.
    // The Geometry graph is global and must never be swapped based on what
    // object is selected in the viewport.
  }

  isVisible$(type: string): Observable<boolean> {
    return this.visibilityService.visibility$(type);
  }

  toggleVisibility(id: string): void {
    this.visibilityService.toggle(id);
  }

  handleCanvasDrop = async (
    event: DragEvent,
    worldPosition: { x: number; y: number },
    dropData: any,
  ): Promise<void> => {
    const objectUuid = this.graphCoreService.GLOBAL_GEOMETRY_ID;

    const nodeId = Number(dropData.nodeDefId);
    if (!nodeId) {
      console.warn('[GeometryNodeEditor] Drop data missing nodeDefId', dropData);
      return;
    }

    // Ensure graph is active before adding
    this.graphCoreService.initializeGeometryGraph();

    this.graphModelService.createNodeFromSchemaNumericId(objectUuid, nodeId, worldPosition);

    setTimeout(() => {
      this.genericEditor()?.updateConnectionPaths();
      this.genericEditor()?.markForCheck?.();
    }, 0);

    try {
      await this.rendererService.executeGraphForObject(objectUuid, this.sceneFacadeService.scene);
    } catch (e) {
      console.error('[GeometryNodeEditor] executeGraphForObject failed:', e);
    }

    this.cdr.markForCheck();
  };

  onCustomAction(event: any): void {
    /* Implement later if needed */
  }

  onInputValueChange(event: any): void {
    //   **/
  }

  resetViewport(): void {
    this.genericEditor()?.resetViewport();
  }

  toggleAllCategories(): void {
    this.genericEditor()?.toggleAllCategories();
  }

  toggleCategory(name: string): void {
    this.genericEditor()?.toggleCategory(name);
  }

  onEditorClosed(): void {
    // Cleanup or close
  }

  updateConnectionPaths(): void {
    this.genericEditor()?.updateConnectionPaths();
  }

  private setupObjectSelection(): void {
    this.objectSelectionService
      .getLastSelectedObject$()
      .pipe(
        filter((obj): obj is THREE.Object3D => obj !== null && !(obj instanceof THREE.DirectionalLightHelper)),
        distinctUntilChanged((a, b) => a.uuid === b.uuid),
        takeUntil(this.destroy$),
      )
      .subscribe((selectedObject) => {
        this.sceneFacadeService.scene.userData['activeObjectUuid'] = selectedObject.uuid;
        this.graphCoreService.switchToObjectGraph(selectedObject.uuid);
        this.cdr.markForCheck();
      });
  }
}
