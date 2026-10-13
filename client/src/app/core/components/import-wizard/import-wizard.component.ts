import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { LayoutService } from '@services/core/layout.service';
import { SidebarPaneComponent } from '@components/sidebar-pane/sidebar-pane.component';
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';
import { ContainerTabs, WorkspaceContainer } from '@core/workspace/models/workspace';
import { WorkspaceManagerService } from '@core/workspace/services/workspace-manager.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-import-wizard',
    standalone: true,
    templateUrl: './import-wizard.component.html',
    imports: [SidebarPaneComponent, WorkspaceContainerComponent],
})
export class ImportWizardComponent implements OnInit, OnDestroy {
    private readonly layoutService = inject(LayoutService);
    private readonly workspaceManagerService = inject(WorkspaceManagerService);
    private readonly wasmLoaderService = inject(WasmLoaderService);

    readonly gridColumns = computed(
        () => `${this.layoutService.leftContainerWidth()}px 1fr ${this.layoutService.rightContainerWidth()}px`,
    );

    private layoutSnapshot: Map<WorkspaceContainer, ContainerTabs> | null = null;

    ngOnInit(): void {
        this.layoutSnapshot = this.workspaceManagerService.snapshotAll();

        this.workspaceManagerService.clearAll();
        this.workspaceManagerService.addTab('viewport', 'main-center', true);
        this.workspaceManagerService.addTab('node-graph', 'main-right', true);
        this.workspaceManagerService.addTab('library', 'main-left', true);

        this.layoutService.setConfiguration('import-wizard');

        void this.wasmLoaderService.ensureOcctBridge().catch((error) => {
            console.error('OCCT bridge initialization failed', error);
        });
    }

    ngOnDestroy(): void {
        if (this.layoutSnapshot) {
            this.workspaceManagerService.restoreAll(this.layoutSnapshot);
            this.layoutSnapshot = null;
        }
    }
}
