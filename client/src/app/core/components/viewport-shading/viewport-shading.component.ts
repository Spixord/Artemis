import * as THREE from 'three';
import { ChangeDetectionStrategy, Component, inject, OnDestroy } from '@angular/core';
import { NgClass } from '@angular/common';
import { Subscription } from 'rxjs';
import { ShadingMode, ViewportShadingService } from '@services/viewport-shading.service';
import { FormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBox, lucideCodesandbox } from '@ng-icons/lucide';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { VisibilityService } from '@services/visibility-service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-viewport-shading',
    templateUrl: './viewport-shading.component.html',
    imports: [NgClass, FormsModule, NgIcon],
    viewProviders: [provideIcons({ lucideBox, lucideCodesandbox })],
})
export class ViewportShadingComponent implements OnDestroy {
    private sceneReadySubscription: Subscription | null = null;

    private readonly viewportShadingService = inject(ViewportShadingService);
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly visibilityService = inject(VisibilityService);

    readonly currentMode = this.viewportShadingService.currentMode;

    buttons: {
        id: string;
        mode: ShadingMode;
        title: string;
        iconName: string;
    }[] = [
        {
            id: 'matcap',
            mode: 'matcap' as const,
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

    setMode(mode: ShadingMode): void {
        if (this.currentMode() === mode) {
            return;
        }

        this.viewportShadingService.setMode(mode);
    }

    private manageMaterialMode(mode: ShadingMode): void {
        if (mode !== 'material') {
            this.sceneCoreService.scene.background = null;
            return;
        }

        const showHDRI = this.visibilityService.visible.workspace.nodeEditor.showHDRI;

        if (showHDRI) {
            this.sceneCoreService.scene.background = this.sceneCoreService.getBackground;
        } else {
            this.sceneCoreService.scene.background = null;
        }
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
    }
}
