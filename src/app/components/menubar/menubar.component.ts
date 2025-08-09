import { Component, ViewChild, inject, OnDestroy } from '@angular/core';
import { PanelModule } from '@shared/panel/panel.module';
import { PanelTab } from '@shared/panel/panel.types';
import { PanelTabsComponent } from '@shared/panel/components/panel-tabs.component';
import { ModelUploaderComponent } from '../model-uploader/model-uploader.component';
import {
  SceneExportService,
  ExportProgress,
  ExportResult,
} from '@services/export/scene-export.service';
import { Subject, takeUntil } from 'rxjs';
import { ExportConfig } from '@interfaces/scene-format';
import { SceneCoreService } from '@services/scene-core.service';

@Component({
  selector: 'app-menubar',
  standalone: true,
  imports: [PanelModule, PanelTabsComponent, ModelUploaderComponent],
  template: `
    <app-panel variant="toolbar" position="top" class="bg-neutral-900">
      <app-panel-content class="px-1 pt-2">
        <app-panel-tabs
          [tabs]="toolbarTabs"
          [activeTab]="activeTab"
          (activeTabChange)="onTabChange($event)"
          (dropdownItemClick)="onDropdownItemClick($event)"
        ></app-panel-tabs>
      </app-panel-content>
    </app-panel>

    <!-- Export Progress Indicator -->
    @if (isExporting) {
      <div
        class="fixed top-16 right-4 bg-neutral-800 border border-neutral-600 rounded-lg p-4 shadow-lg z-50 min-w-80"
      >
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-sm font-medium text-white">Exporting Scene</h3>
          <button
            (click)="cancelExport()"
            class="text-neutral-400 hover:text-white transition-colors"
            title="Cancel Export"
          >
            <i class="fas fa-times"></i>
          </button>
        </div>

        <div class="mb-2">
          <div class="flex justify-between text-xs text-neutral-300 mb-1">
            <span>{{ exportProgress?.message || 'Processing...' }}</span>
            <span>{{ exportProgress?.progress || 0 }}%</span>
          </div>
          <div class="w-full bg-neutral-700 rounded-full h-2">
            <div
              class="bg-blue-500 h-2 rounded-full transition-all duration-300 ease-out"
              [style.width.%]="exportProgress?.progress || 0"
            ></div>
          </div>
        </div>

        @if (exportProgress?.stage) {
          <div class="text-xs text-neutral-400">
            Stage: {{ exportProgress?.stage }}
          </div>
        }
      </div>
    }

    <!-- Hidden model uploader component for programmatic file uploads -->
    <app-model-uploader #modelUploader></app-model-uploader>
  `,
  styles: [],
})
export class MenubarComponent implements OnDestroy {
  @ViewChild('modelUploader') modelUploader!: ModelUploaderComponent;

  private readonly sceneExportService = inject(SceneExportService);
  private readonly sceneCoreService = inject(SceneCoreService);

  private destroy$ = new Subject<void>();
  public exportProgress: ExportProgress | null = null;
  public isExporting = false;

  constructor() {
    // Subscribe to export progress
    this.sceneExportService.exportProgress$
      .pipe(takeUntil(this.destroy$))
      .subscribe((progress) => {
        this.exportProgress = progress;
      });

    // Subscribe to export status
    this.sceneExportService.isExporting$
      .pipe(takeUntil(this.destroy$))
      .subscribe((isExporting) => {
        this.isExporting = isExporting;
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
        { id: 'separator1', label: '', separator: true },
        {
          id: 'import',
          label: 'Import',
          icon: 'fas fa-file-import',
          children: [
            {
              id: 'import-gltf',
              label: 'glTF (.gltf)',
              icon: 'fas fa-cube',
              action: () => this.modelUploader.triggerGltfUpload(),
            },
            {
              id: 'import-glb',
              label: 'glTF Binary (.glb)',
              icon: 'fas fa-cube',
              action: () => this.modelUploader.triggerGlbUpload(),
            },
            {
              id: 'import-obj',
              label: 'Wavefront OBJ (.obj)',
              icon: 'fas fa-shapes',
              action: () => this.modelUploader.triggerObjUpload(),
            },
            {
              id: 'import-fbx',
              label: 'Autodesk FBX (.fbx)',
              icon: 'fas fa-box',
              action: () => this.modelUploader.triggerFbxUpload(),
            },
            {
              id: 'import-dae',
              label: 'COLLADA (.dae)',
              icon: 'fas fa-project-diagram',
              action: () => this.modelUploader.triggerDaeUpload(),
            },
            {
              id: 'import-3ds',
              label: '3D Studio (.3ds)',
              icon: 'fas fa-cubes',
              action: () => this.modelUploader.trigger3dsUpload(),
            },
          ],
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

  onTabChange(tabId: string) {
    this.activeTab = tabId;
    console.log(this.activeTab);
  }

  onDropdownItemClick(event: { tab: any; item: any }) {
    console.log(
      'Dropdown item clicked:',
      event.tab.label,
      '->',
      event.item.label,
    );
  }

  private handleFileAction(action: string) {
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

  private handleEditAction(action: string) {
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
  private performExport(
    config: Partial<ExportConfig>,
    extension: string,
  ): void {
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
      const mimeType =
        extension === 'glb' ? 'model/gltf-binary' : 'model/gltf+json';

      // Download the file
      this.downloadFile(result.data as ArrayBuffer, mimeType, extension);

      // Show warnings if any
      if (result.warnings.length > 0) {
        console.warn(
          `${extension.toUpperCase()} export warnings:`,
          result.warnings,
        );
      }
    } else {
      console.error(`${extension.toUpperCase()} export failed:`, result.errors);
      this.handleExportError(result.errors.join(', '), extension);
    }
  }

  /**
   * Download file to user's device
   */
  private downloadFile(
    data: ArrayBuffer,
    mimeType: string,
    extension: string,
  ): void {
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
    const errorMessage =
      typeof error === 'string' ? error : error.message || 'Unknown error';
    console.error(`${format.toUpperCase()} export error:`, errorMessage);

    // Show error to user (you could replace this with a proper notification system)
    alert(`${format.toUpperCase()} export failed: ${errorMessage}`);
  }

  /**
   * Format file size for display
   */
  private formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  /**
   * Cancel current export operation
   */
  public cancelExport(): void {
    this.sceneExportService.cancelExport();
    console.log('Export operation cancelled');
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
