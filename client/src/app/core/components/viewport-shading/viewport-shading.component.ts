import * as THREE from 'three';
import { ChangeDetectionStrategy, Component, inject, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBox, lucideCodesandbox } from '@ng-icons/lucide';

import { ShadingMode, ViewportShadingService } from '@services/viewport-shading.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { VisibilityService } from '@services/visibility-service';
import { ArtemisButtonComponent } from '@shared/components/button';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-viewport-shading',
    standalone: true,
    templateUrl: './viewport-shading.component.html',
    imports: [NgIcon, ArtemisButtonComponent],
    viewProviders: [
        provideIcons({
            lucideBox,
            lucideCodesandbox,
        }),
    ],
})
export class ViewportShadingComponent implements OnDestroy {
    private sceneReadySubscription: Subscription | null = null;

    private readonly viewportShadingService = inject(ViewportShadingService);
    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly visibilityService = inject(VisibilityService);

    readonly currentMode = this.viewportShadingService.currentMode;

    readonly buttons: {
        id: string;
        mode: ShadingMode;
        title: string;
        iconName: string;
    }[] = [
        {
            id: 'matcap',
            mode: 'matcap',
            title: 'Solid',
            iconName: 'lucideBox',
        },
        {
            id: 'wireframe',
            mode: 'wireframe',
            title: 'Wireframe',
            iconName: 'viewport-wireframe',
        },
        {
            id: 'material',
            mode: 'material',
            title: 'Material',
            iconName: 'lucideCodesandbox',
        },
        {
            id: 'rendered',
            mode: 'rendered',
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

        this.sceneCoreService.scene.background = showHDRI ? this.sceneCoreService.getBackground : null;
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
