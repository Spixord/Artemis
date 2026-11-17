import { ChangeDetectionStrategy, Component, inject, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { GenericNodeEditorComponent } from '@core/domains/node-graph/components/generic-node-editor/generic-node-editor.component';
import { ShaderBallComponent } from './shader-ball/shader-ball.component';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { VisibilityService } from '@services/visibility-service';
import { MaterialXDomainConfigService } from '@core/domains/materialx/services/materialx-domain-config.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideSidebarClose, lucideSidebarOpen } from '@ng-icons/lucide';
import { ShaderNodePaletteComponent } from '@core/domains/materialx/components/materialx-node-editor/node-palette/shader-node-palette.component';
import { GraphModelService } from '@core/domains/materialx/services/graph-model.service';
import { Observable, Subject, takeUntil } from 'rxjs';
import * as THREE from 'three';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import {
    tablerBinaryTree,
    tablerBrandStackshare,
    tablerCrystalBall,
    tablerDragDrop,
    tablerDragDrop2,
    tablerFileTypeXml,
    tablerListTree,
    tablerSphere,
    tablerX,
    tablerZoomReset,
} from '@ng-icons/tabler-icons';
import { MaterialXNodeOperationsService } from '@core/domains/materialx/services/graph/materialx-node-operations.service';
import { PanelTab } from '@shared/panel/panel.types';
import { PanelTabsComponent } from '@shared/panel/components/panel-tabs.component';
import { ShaderIntegrationService } from '@core/domains/materialx/services/graph/shader-integration.service';
import { NodeGraph, ViewportState } from '@core/domains/node-graph/types/node-graph.types';
import { GraphStatusBarComponent } from '@core/domains/node-graph/components/generic-node/graph-status-bar/graph-status-bar.component';
import { SidePanelComponent } from '@core/workspace/panels/components/side-panel.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-shader-node-editor',
    standalone: true,
    imports: [
        CommonModule,
        ShaderBallComponent,
        NgIcon,
        ShaderNodePaletteComponent,
        GenericNodeEditorComponent,
        PanelTabsComponent,
        GraphStatusBarComponent,
        SidePanelComponent,
    ],
    viewProviders: [
        provideIcons({
            lucideSidebarClose,
            lucideSidebarOpen,
            tablerListTree,
            tablerZoomReset,
            tablerDragDrop,
            tablerDragDrop2,
            tablerX,
            tablerFileTypeXml,
            tablerBinaryTree,
            tablerBrandStackshare,
            tablerSphere,
            tablerCrystalBall,
        }),
    ],
    templateUrl: './shader-node-editor.component.html',
})
export class ShaderNodeEditorComponent implements OnInit {
    searchQuery = '';
    currentObject!: THREE.Mesh;

    @ViewChild(GenericNodeEditorComponent)
    genericEditor!: GenericNodeEditorComponent;

    private readonly shaderIntegrationService = inject(ShaderIntegrationService);
    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly materialXConfigService = inject(MaterialXDomainConfigService);
    private readonly visibilityService = inject(VisibilityService);
    private readonly graphModelService = inject(GraphModelService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly nodeOperationsService = inject(MaterialXNodeOperationsService);
    private destroy$ = new Subject<void>();

    get graph(): NodeGraph | null {
        return this.genericEditor?.graph() ?? null;
    }

    get viewport(): ViewportState | undefined {
        return this.genericEditor?.viewport();
    }

    get workspace(): any {
        return this.visibilityService.visible.workspace;
    }

    get currentId(): string | null {
        return this.graphModelService.currentObjectUuid;
    }

    get isInSubgraph(): boolean {
        return this.graphModelService.isInSubgraph;
    }

    get toolbarTabs(): PanelTab[] {
        return [
            {
                id: 'export',
                iconName: 'tablerFileTypeXml',
                noTheme: true,
                label: '',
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
        ];
    }

    ngOnInit(): void {
        this.domainRegistryService.switchDomain('Material');
        this.setupObjectSelection();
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
        if (!this.graphModelService.currentObjectUuid) {
            this.graphModelService.switchToObjectGraph('shaderball_default');
        }

        const position = { x: worldPosition.x, y: worldPosition.y };

        await this.graphModelService.addNode(
            String(dropData.nodeDefId),
            position,
            String(dropData.name),
            String(dropData.category),
            String(dropData.type),
        );
    };

    onCustomAction(event: any): void {
        if (event.actionId === 'toggle-material') {
            this.handleMaterialToggle(event.nodeId);
        }
    }

    async createCustomNodeGraph(): Promise<void> {
        if (!this.currentObject || this.isInSubgraph) {
            return;
        }

        await this.graphModelService.createCustomNodeGraph(this.currentObject);
    }

    autoArrangeNodes(): void {
        if (!this.graph || this.graph.nodes.size === 0) {
            return;
        }

        const nodes = Array.from(this.graph.nodes.values());
        this.nodeOperationsService.autoArrangeNodes(nodes);
    }

    switchToShaderBall(): void {
        this.currentObject = this.graphModelService.createShaderBallProxy();
        this.graphModelService.switchToObjectGraph('shaderball_default');
    }

    importMaterialX(importToCurrent = false): void {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.mtlx,.xml';

        input.onchange = (e: any): void => {
            const file = e.target.files[0];
            if (!file) {
                return;
            }

            const reader = new FileReader();
            reader.onload = async (event: any): Promise<void> => {
                const xmlContent = event.target.result;

                if (importToCurrent) {
                    await this.graphModelService.importMaterialXToCurrentGraph(xmlContent);
                }
            };

            reader.readAsText(file);
        };

        input.click();
    }

    exportMaterialX(exportAll?: boolean): void {
        void this.graphModelService.exportMaterialXDocument(exportAll);
    }

    onInputValueChange(event: any): void {
        const currentMesh = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;

        this.shaderIntegrationService.updateUniformValueDirectly(
            currentMesh || this.currentObject,
            event.nodeId,
            event.inputName,
            event.value,
            event.inputType,
        );
    }

    resetViewport(): void {
        this.genericEditor?.resetViewport();
    }

    toggleAllCategories(): void {
        this.genericEditor?.toggleAllCategories();
    }

    toggleCategory(name: string): void {
        this.genericEditor?.toggleCategory(name);
    }

    onEditorClosed(): void {}

    private setupObjectSelection(): void {
        this.objectSelectionService
            .getLastSelectedObject$()
            .pipe(takeUntil(this.destroy$))
            .subscribe((selectedObject) => {
                if (selectedObject && !(selectedObject instanceof THREE.DirectionalLightHelper)) {
                    if (this.graphModelService.switchToObjectGraph(selectedObject.uuid)) {
                        const mesh = selectedObject as THREE.Mesh;
                        this.objectSelectionService.getMaterialRequiredAttributes(mesh);
                        this.switchMaterialAtShaderBall(mesh);
                    }
                } else {
                    this.graphModelService.switchToObjectGraph('shaderball_default');
                }
            });
    }

    private switchMaterialAtShaderBall(mesh: THREE.Mesh): void {
        if (mesh && this.materialXShaderService.shaderBall) {
            this.materialXShaderService.setCurrentMesh(mesh);
        }
    }

    private handleMaterialToggle(nodeId: number): void {
        const currentMesh = this.objectSelectionService.getLastSelectedObject() as THREE.Mesh;
        if (!currentMesh) {
            return;
        }

        const [assignName, geomName] = this.graphModelService.createAssignNameAndGeomName(currentMesh);
        const isActive = this.graphModelService.isNodeAssignedToGeometry(nodeId);

        if (isActive) {
            void this.graphModelService.assignMaterialToGeometry(currentMesh, assignName, geomName, -1);
        } else {
            void this.graphModelService.assignMaterialToGeometry(currentMesh, assignName, geomName, nodeId);
        }
    }
}
