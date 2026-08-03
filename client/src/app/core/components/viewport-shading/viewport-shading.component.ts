import * as THREE from 'three';
import { ChangeDetectionStrategy, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { NgClass } from '@angular/common';
import { distinctUntilChanged, Subscription } from 'rxjs';
import { ShadingMode, ViewportShadingService } from '@services/viewport-shading.service';
import { FormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBox, lucideCodesandbox } from '@ng-icons/lucide';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { MaterialXWasmService } from '@core/domains/materialx/services/materialx-wasm.service';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { VisibilityService } from '@services/visibility-service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-viewport-shading',
    templateUrl: './viewport-shading.component.html',
    imports: [NgClass, FormsModule, NgIcon],
    viewProviders: [provideIcons({ lucideBox, lucideCodesandbox })],
})
export class ViewportShadingComponent implements OnInit, OnDestroy {
    currentMode: ShadingMode = 'solid';

    private sceneReadySubscription: Subscription | null = null;
    private modeSubscription: Subscription | null = null;

    private readonly viewportShadingService = inject(ViewportShadingService);
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly materialXWasmService = inject(MaterialXWasmService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly visibilityService = inject(VisibilityService);

    buttons: {
        id: string;
        mode: ShadingMode;
        title: string;
        iconName: string;
    }[] = [
        {
            id: 'solid',
            mode: 'solid' as const,
            title: 'Solid',
            iconName: 'lucideBox',
        },
        {
            id: 'wireframe',
            mode: 'wireframe' as const,
            title: 'Wireframe',
            iconName: 'viewport-wireframe',
        },
        {
            id: 'material',
            mode: 'material' as const,
            title: 'Material',
            iconName: 'lucideCodesandbox',
        },
        {
            id: 'rendered',
            mode: 'rendered' as const,
            title: 'Rendered',
            iconName: 'viewport-rendered',
        },
    ];

    ngOnInit(): void {
        this.currentMode = this.viewportShadingService.currentMode;

        this.modeSubscription = this.viewportShadingService.currentMode$
            .pipe(distinctUntilChanged())
            .subscribe((mode) => {
                if (mode !== this.currentMode) {
                    this.currentMode = mode;
                    this.manageMaterialMode(mode).then(() => this.applyModeToScene());
                }
            });
    }

    private async manageMaterialMode(mode: ShadingMode): Promise<void> {
        if (mode !== 'material') {
            this.sceneCoreService.scene.background = null;
            return;
        }

        this.visibilityService
            .visibility$(this.visibilityService.visible.workspace.nodeEditor.showHDRI)
            .subscribe((value) => {
                if (value && mode === 'material') {
                    this.sceneCoreService.scene.background = this.sceneCoreService.getBackground;
                } else {
                    this.sceneCoreService.scene.background = null;
                }
            });
    }

    setMode(mode: ShadingMode): void {
        if (this.currentMode === mode) {
            return;
        }
        this.viewportShadingService.setMode(mode);
    }

    private applyModeToScene(): void {
        const scene = this.sceneCoreService.scene;
        const allObjects: THREE.Object3D[] = [];

        const debugGroup = new THREE.Group();
        debugGroup.name = 'DebugGroup';
        debugGroup.userData['isUserAsset'] = true;

        const debugMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
        debugMesh.name = 'DebugMesh';
        debugMesh.userData['isUserAsset'] = true;

        debugGroup.add(debugMesh);
        allObjects.push(debugGroup);

        scene.traverse((object) => {
            if (object.userData['isUserAsset'] === true) {
                allObjects.push(object);
            }
        });

        this.viewportShadingService.applyModeToObjects(allObjects);
    }

    ngOnDestroy(): void {
        this.sceneReadySubscription?.unsubscribe();
        this.modeSubscription?.unsubscribe();
    }
}
