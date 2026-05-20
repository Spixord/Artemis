import { ChangeDetectionStrategy, Component, inject, OnDestroy, TemplateRef, viewChild } from '@angular/core';
import { PanelModule } from '@shared/panel/panel.module';
import { PanelTab } from '@shared/panel/panel.types';
import { ModelUploaderComponent } from '@core/components/model-uploader/model-uploader.component';
import { ExportProgress, ExportResult, SceneExportService } from '@services/export/scene-export.service';
import { Subject, takeUntil } from 'rxjs';
import { ExportConfig } from '@interfaces/scene-format';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBell } from '@ng-icons/lucide';
import { NgOptimizedImage } from '@angular/common';
import { SceneSaveManagerService } from '@services/scene/scene-save-manager.service';
import { ModalOverlayService } from '@shared/modal-shell/services/modal-overlay.service';
import { ImportWizardComponent } from '@components/import-wizard/import-wizard.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-menubar',
    standalone: true,
    imports: [PanelModule, ModelUploaderComponent, NgIcon, NgOptimizedImage],
    templateUrl: './menubar.component.html',
    viewProviders: [provideIcons({ lucideBell })],
    styles: [],
})
export class MenubarComponent implements OnDestroy {
    readonly modelUploader = viewChild.required<ModelUploaderComponent>('modelUploader');

    private readonly sceneExportService = inject(SceneExportService);
    private readonly sceneSaveManager = inject(SceneSaveManagerService);
    private readonly modalOverlayService = inject(ModalOverlayService);

    private destroy$ = new Subject<void>();
    exportProgress: ExportProgress | null = null;
    isExporting = false;
    isSaving = false;
    lastSaveTime: Date | null = null;

    constructor() {
        // Subscribe to export progress
        this.sceneExportService.exportProgress$.pipe(takeUntil(this.destroy$)).subscribe((progress) => {
            this.exportProgress = progress;
        });

        // Subscribe to export status
        this.sceneExportService.isExporting$.pipe(takeUntil(this.destroy$)).subscribe((isExporting) => {
            this.isExporting = isExporting;
        });

        // Subscribe to save state
        this.sceneSaveManager
            .getSaveState$()
            .pipe(takeUntil(this.destroy$))
            .subscribe((state) => {
                this.isSaving = state.isSaving;
                this.lastSaveTime = state.lastSaveTime || null;
            });
    }

    toolbarTabs: PanelTab[] = [
        {
            id: 'file',
            label: 'File',
            type: 'dropdown' as const,
            children: [
                {
                    id: 'new',
                    label: 'New',
                    shortcut: 'Ctrl+N',
                    action: () => this.handleFileAction('new'),
                },
                {
                    id: 'open',
                    label: 'Open',
                    shortcut: 'Ctrl+O',
                    action: () => this.handleFileAction('open'),
                },
                {
                    id: 'recent',
                    label: 'Open Recent',
                    shortcut: 'Ctrl+S',
                    action: () => this.handleFileAction('save'),
                },
                {
                    id: 'save',
                    label: 'Save',
                    shortcut: 'Ctrl+S',
                    action: () => this.handleFileAction('save'),
                },
                {
                    id: 'save-as',
                    label: 'Save As',
                    shortcut: 'Ctrl+Shift+S',
                    action: () => this.handleFileAction('save-as'),
                },
                { id: 'separator1', label: '', separator: true },
                {
                    id: 'import',
                    label: 'Import',
                    icon: 'fas fa-file-import',
                    action: () => this.openImportWizard(),
                },
                {
                    id: 'export',
                    label: 'Export',
                    icon: 'fas fa-file-export',
                    children: [
                        {
                            id: 'export-gltf',
                            label: 'glTF (.gltf)',
                            icon: 'fas fa-cube',
                            action: () => this.handleFileAction('export-gltf'),
                        },
                        {
                            id: 'export-glb',
                            label: 'glTF Binary (.glb)',
                            icon: 'fas fa-cube',
                            action: () => this.handleFileAction('export-glb'),
                        },
                    ],
                },
                { id: 'separator2', label: '', separator: true },
                {
                    id: 'exit',
                    label: 'Exit',
                    shortcut: 'Alt+F4',
                    action: () => this.handleFileAction('exit'),
                },
            ],
        },
        {
            id: 'edit',
            label: 'Edit',
            type: 'dropdown' as const,
            children: [
                {
                    id: 'undo',
                    label: 'Undo',
                    shortcut: 'Ctrl+Z',
                    action: () => this.handleEditAction('undo'),
                },
                {
                    id: 'redo',
                    label: 'Redo',
                    shortcut: 'Ctrl+Y',
                    action: () => this.handleEditAction('redo'),
                },
                { id: 'separator1', label: '', separator: true },
                {
                    id: 'cut',
                    label: 'Cut',
                    shortcut: 'Ctrl+X',
                    action: () => this.handleEditAction('cut'),
                },
                {
                    id: 'copy',
                    label: 'Copy',
                    shortcut: 'Ctrl+C',
                    action: () => this.handleEditAction('copy'),
                },
                {
                    id: 'paste',
                    label: 'Paste',
                    shortcut: 'Ctrl+V',
                    action: () => this.handleEditAction('paste'),
                },
            ],
        },
        { id: 'view', label: 'View', type: 'tab' as const },
    ];

    activeTab = '';

    onTabChange(tabId: string): void {
        this.activeTab = tabId;
        console.log(this.activeTab);
    }

    openImportWizard(): void {
        this.modalOverlayService.open('Import Wizard', ImportWizardComponent);
    }

    private handleFileAction(action: string): void {
        console.log('File action:', action);

        switch (action) {
            case 'new':
                // Handle new file
                break;
            case 'open':
                // Handle open file
                break;
            case 'save':
                // Handle save file
                this.handleSave();
                break;
            case 'recent':
                // Handle recent files
                break;
            case 'exit':
                // Handle exit
                break;
            case 'export-gltf':
                this.exportAsGLTF();
                break;
            case 'export-glb':
                this.exportAsGLB();
                break;
        }
    }

    private handleEditAction(action: string): void {
        console.log('Edit action:', action);

        switch (action) {
            case 'undo':
                // Handle undo
                break;
            case 'redo':
                // Handle redo
                break;
            case 'cut':
                // Handle cut
                break;
            case 'copy':
                // Handle copy
                break;
            case 'paste':
                // Handle paste
                break;
        }
    }

    private async handleSave(): Promise<void> {
        if (this.isSaving) {
            console.warn('Save already in progress');
            return;
        }

        try {
            console.log('Saving scene...');
            const result = await this.sceneSaveManager.save('Manual save');
            console.log('Scene saved successfully', result);
            // Optionally show notification: "Scene saved"
        } catch (error) {
            console.error('Failed to save scene:', error);
            // Optionally show error notification
            alert(`Failed to save scene: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    }

    /**
     * Export scene as GLTF format
     */
    private exportAsGLTF(): void {
        if (this.isExporting) {
            console.warn('Export already in progress');
            return;
        }

        const exportConfig: Partial<ExportConfig> = {
            format: 'GLTF',
            embedAssets: false,
            includeExtensions: ['metadata', 'hierarchy'],
            maxTextureSize: 2048,
            enableDraco: false,
        };

        this.performExport(exportConfig, 'gltf');
    }

    /**
     * Export scene as GLB format
     */
    private exportAsGLB(): void {
        if (this.isExporting) {
            console.warn('Export already in progress');
            return;
        }

        const exportConfig: Partial<ExportConfig> = {
            format: 'GLB',
            embedAssets: true,
            includeExtensions: ['metadata', 'hierarchy'],
            maxTextureSize: 2048,
            enableDraco: false,
        };

        this.performExport(exportConfig, 'glb');
    }

    /**
     * Perform the export operation
     */
    private performExport(config: Partial<ExportConfig>, extension: string): void {
        console.log(`Starting ${extension.toUpperCase()} export:`, config);

        this.sceneExportService
            .exportScene(config)
            .pipe(takeUntil(this.destroy$))
            .subscribe({
                next: (result: ExportResult) => {
                    this.handleExportResult(result, extension);
                },
                error: (error) => {
                    console.error(`${extension.toUpperCase()} export failed:`, error);
                    this.handleExportError(error, extension);
                },
            });
    }

    /**
     * Handle successful export result
     */
    private handleExportResult(result: ExportResult, extension: string): void {
        if (result.success && result.data) {
            console.log(`${extension.toUpperCase()} export completed:`, {
                fileSize: this.formatFileSize(result.fileSize),
                totalTime: `${result.totalTime}ms`,
            });

            // Determine MIME type
            const mimeType = extension === 'glb' ? 'model/gltf-binary' : 'model/gltf+json';

            // Download the file
            this.downloadFile(result.data as ArrayBuffer, mimeType, extension);

            // Show warnings if any
            if (result.warnings.length > 0) {
                console.warn(`${extension.toUpperCase()} export warnings:`, result.warnings);
            }
        } else {
            console.error(`${extension.toUpperCase()} export failed:`, result.errors);
            this.handleExportError(result.errors.join(', '), extension);
        }
    }

    /**
     * Download file to user's device
     */
    private downloadFile(data: ArrayBuffer, mimeType: string, extension: string): void {
        const blob = new Blob([data], { type: mimeType });
        const url = URL.createObjectURL(blob);

        // Generate filename with timestamp
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = `scene_export_${timestamp}.${extension}`;

        // Create and trigger download
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        // Clean up
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        console.log(`File downloaded: ${filename}`);
    }

    /**
     * Handle export error
     */
    private handleExportError(error: any, format: string): void {
        const errorMessage = typeof error === 'string' ? error : error.message || 'Unknown error';
        console.error(`${format.toUpperCase()} export error:`, errorMessage);

        // Show error to user (you could replace this with a proper notification system)
        alert(`${format.toUpperCase()} export failed: ${errorMessage}`);
    }

    /**
     * Format file size for display
     */
    private formatFileSize(bytes: number): string {
        if (bytes === 0) {
            return '0 Bytes';
        }
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    /**
     * Cancel current export operation
     */
    cancelExport(): void {
        this.sceneExportService.cancelExport();
        console.log('Export operation cancelled');
    }

    ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();
    }
}
