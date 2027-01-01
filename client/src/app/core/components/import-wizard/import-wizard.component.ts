import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { LayoutService } from '@services/core/layout.service';
import { SidebarPaneComponent } from '@components/sidebar-pane/sidebar-pane.component';
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';
import { ContainerTabs, WorkspaceContainer } from '@core/workspace/models/workspace';
import { WorkspaceManagerService } from '@core/workspace/services/workspace-manager.service';
import { StepImportService } from '@app/plugins/cad/services/step-import.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { extensionOf, StoredFile } from '@features/files/models/stored-file.model';
import { AssetManagerComponent } from '@features/files/components/asset-manager/asset-manager.component';
import { CadFileImporter } from '@app/plugins/cad/services/cad-file-importer';
import { FILE_IMPORTERS, FileImporter } from '@features/files/models/file-importer';

type Stage = 'select' | 'workspace';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-import-wizard',
    standalone: true,
    templateUrl: './import-wizard.component.html',
    providers: [
        StepImportService,
        TapeExecutorService,
        GraphSessionService,
        CadFileImporter,
        { provide: FILE_IMPORTERS, useExisting: CadFileImporter, multi: true },
    ],
    imports: [SidebarPaneComponent, WorkspaceContainerComponent, AssetManagerComponent],
})
export class ImportWizardComponent implements OnInit, OnDestroy {
    private readonly layoutService = inject(LayoutService);
    private readonly workspaceManagerService = inject(WorkspaceManagerService);
    private readonly stepImportService = inject(StepImportService);
    private readonly importers = inject(FILE_IMPORTERS, { optional: true }) ?? [];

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

    private importerFor(file: StoredFile): FileImporter | undefined {
        return this.importers.find((importer) => importer.extensions.includes(file.extension));
    }

    async importSelected(files: StoredFile[]): Promise<void> {
        if (files.length === 0) {
            return;
        }

        const runnable: { file: StoredFile; importer: FileImporter }[] = [];
        const errors: string[] = [];

        for (const file of files) {
            const importer = this.importerFor(file);

            if (importer) {
                runnable.push({ file, importer });
            } else {
                errors.push(`${file.name}: no importer for .${extensionOf(file.name)} files yet`);
            }
        }

        if (runnable.length === 0) {
            this.importError.set(errors.join(' · '));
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

        for (const { file, importer } of runnable) {
            try {
                await importer.import(file, jobContext);
            } catch (error) {
                console.error('Import failed', file.name, error);
                errors.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }

        this.importError.set(errors.length > 0 ? errors.join(' · ') : null);
        this.importing.set(false);
    }

    ngOnDestroy(): void {
        if (this.layoutApplied && this.layoutSnapshot) {
            this.workspaceManagerService.restoreAll(this.layoutSnapshot);
            this.layoutSnapshot = null;
        }
    }
}
