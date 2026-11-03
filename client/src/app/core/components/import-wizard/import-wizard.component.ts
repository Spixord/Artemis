import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { LayoutService } from '@services/core/layout.service';
import { SidebarPaneComponent } from '@components/sidebar-pane/sidebar-pane.component';
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';
import { ContainerTabs, WorkspaceContainer } from '@core/workspace/models/workspace';
import { WorkspaceManagerService } from '@core/workspace/services/workspace-manager.service';
import { StepImportService } from '@app/plugins/cad/services/step-import.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { StoredFile } from '@features/files/models/stored-file.model';
import { AssetManagerComponent } from '@features/files/components/asset-manager/asset-manager.component';

type Stage = 'select' | 'workspace';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-import-wizard',
    standalone: true,
    templateUrl: './import-wizard.component.html',
    providers: [StepImportService, TapeExecutorService, GraphSessionService],
    imports: [SidebarPaneComponent, WorkspaceContainerComponent, AssetManagerComponent],
})
export class ImportWizardComponent implements OnInit, OnDestroy {
    private readonly layoutService = inject(LayoutService);
    private readonly workspaceManagerService = inject(WorkspaceManagerService);
    private readonly stepImportService = inject(StepImportService);

    readonly stage = signal<Stage>('select');
    readonly importing = signal(false);
    readonly importError = signal<string | null>(null);

    readonly gridColumns = computed(
        () => `${this.layoutService.leftContainerWidth()}px 1fr ${this.layoutService.rightContainerWidth()}px`,
    );

    private layoutSnapshot: Map<WorkspaceContainer, ContainerTabs> | null = null;
    private layoutApplied = false;

    ngOnInit(): void {
        this.layoutSnapshot = this.workspaceManagerService.snapshotAll();

        this.layoutService.setConfiguration('import-wizard');
    }

    async importSelected(files: StoredFile[]): Promise<void> {
        if (files.length === 0) {
            return;
        }

        this.workspaceManagerService.clearAll();

        const viewportTabId = this.workspaceManagerService.addTab('viewport', 'main-center', true);

        const nodeGraphTabId = this.workspaceManagerService.addTab('node-graph', 'main-right', true, true);

        const outlinerTabId = this.workspaceManagerService.addTab('scene-outliner', 'main-left', true);

        if (!viewportTabId || !nodeGraphTabId || !outlinerTabId) {
            this.importError.set('Failed to initialize the import workspace.');
            return;
        }

        const jobContext = this.workspaceManagerService.getTabJobContext(viewportTabId);

        if (!jobContext) {
            this.importError.set('Failed to resolve the import workspace.');
            return;
        }

        this.layoutApplied = true;
        this.stage.set('workspace');

        this.importing.set(true);
        this.importError.set(null);

        try {
            for (const file of files) {
                await this.stepImportService.importStored(file.id, file.name, file.sizeBytes, undefined, jobContext);
            }
        } catch (error) {
            console.error('STEP import failed', error);

            this.importError.set(error instanceof Error ? error.message : String(error));
        } finally {
            this.importing.set(false);
        }
    }

    ngOnDestroy(): void {
        if (this.layoutApplied && this.layoutSnapshot) {
            this.workspaceManagerService.restoreAll(this.layoutSnapshot);
            this.layoutSnapshot = null;
        }
    }
}
