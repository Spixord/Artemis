import * as THREE from 'three';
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
import {
  AssetBundlerService,
  BundleResult,
  BundleOptions,
} from '@services/export/asset-bundler.service';
import { Subject, takeUntil, combineLatest, switchMap, map } from 'rxjs';
import { ExportConfig } from '@interfaces/scene-format';
import { SerializationContext } from '@interfaces/scene-extensions';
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
    @if (isExporting || isBundling) {
      <div
        class="fixed top-16 right-4 bg-neutral-800 border border-neutral-600 rounded-lg p-4 shadow-lg z-50 min-w-80"
      >
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-sm font-medium text-white">
            {{ isBundling ? 'Bundling Scene Assets' : 'Exporting Scene' }}
          </h3>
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
            <span>{{ getCombinedStatusMessage() }}</span>
            <span>{{ getCombinedProgress() }}%</span>
          </div>
          <div class="w-full bg-neutral-700 rounded-full h-2">
            <div
              class="bg-blue-500 h-2 rounded-full transition-all duration-300 ease-out"
              [style.width.%]="getCombinedProgress()"
            ></div>
          </div>
        </div>

        @if (isBundling) {
          <!-- Additional bundling info -->
          <div class="text-xs text-neutral-400 mb-2">
            <div class="flex justify-between">
              <span>Bundling Progress:</span>
              <span>{{ bundlingProgress }}%</span>
            </div>
          </div>
        }

        @if (exportProgress?.currentAsset) {
          <div class="text-xs text-neutral-400">
            Processing: {{ exportProgress?.currentAsset }}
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
  private readonly assetBundlerService = inject(AssetBundlerService);
  private readonly sceneCoreService = inject(SceneCoreService);

  private destroy$ = new Subject<void>();
  public exportProgress: ExportProgress | null = null;
  public isExporting = false;

  public bundlingProgress = 0;
  public isBundling = false;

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

    this.assetBundlerService.bundlingProgress$
      .pipe(takeUntil(this.destroy$))
      .subscribe((progress) => {
        this.bundlingProgress = progress;
      });

    this.assetBundlerService.isBundling$
      .pipe(takeUntil(this.destroy$))
      .subscribe((isBundling) => {
        this.isBundling = isBundling;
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
            {
              id: 'export-obj',
              label: 'Wavefront OBJ (.obj)',
              icon: 'fas fa-shapes',
              action: () => this.handleFileAction('export-obj'),
            },
            {
              id: 'export-fbx',
              label: 'Autodesk FBX (.fbx)',
              icon: 'fas fa-box',
              action: () => this.handleFileAction('export-fbx'),
            },
            {
              id: 'export-dae',
              label: 'COLLADA (.dae)',
              icon: 'fas fa-project-diagram',
              action: () => this.handleFileAction('export-dae'),
            },
            {
              id: 'export-stl',
              label: 'STL (.stl)',
              icon: 'fas fa-print',
              action: () => this.handleFileAction('export-stl'),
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
    // Implement file actions here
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
      case 'export-obj':
        // Handle export Wavefront OBJ
        break;
      case 'export-fbx':
        // Handle export Autodesk FBX
        break;
      case 'export-dae':
        // Handle export COLLADA
        break;
      case 'export-stl':
        // Handle export STL
        break;
    }
  }

  private handleEditAction(action: string) {
    console.log('Edit action:', action);
    // Implement edit actions here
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
   * Export scene as GLTF format with comprehensive progress tracking
   */
  private exportAsGLTF(): void {
    if (this.isExporting || this.isBundling) {
      console.warn('Export already in progress');
      return;
    }

    const exportConfig: Partial<ExportConfig> = {
      format: 'GLTF',
      embedAssets: false,
      optimizeGeometry: true,
      optimizeTextures: true,
      compressionLevel: 6,
      includeExtensions: [
        'EDITOR_metadata',
        'EDITOR_hierarchy',
        'EDITOR_state',
      ],
      maxTextureSize: 2048,
      generateMipmaps: true,
    };

    const bundleOptions: Partial<BundleOptions> = {
      embedAssets: false,
      compressionLevel: 6,
      optimizeAssets: true,
      generateChecksums: true,
      includeManifest: true,
      targetFormat: 'GLTF',
      maxAssetSize: 50 * 1024 * 1024,
      chunkAssets: false,
    };

    this.performEnhancedExport(exportConfig, bundleOptions, 'GLTF');
  }

  /**
   * Export scene as GLB format with comprehensive progress tracking
   */
  private exportAsGLB(): void {
    if (this.isExporting || this.isBundling) {
      console.warn('Export already in progress');
      return;
    }

    const exportConfig: Partial<ExportConfig> = {
      format: 'GLB',
      embedAssets: true,
      optimizeGeometry: true,
      optimizeTextures: true,
      compressionLevel: 6,
      includeExtensions: [
        'EDITOR_metadata',
        'EDITOR_hierarchy',
        'EDITOR_state',
      ],
      maxTextureSize: 2048,
      generateMipmaps: true,
    };

    const bundleOptions: Partial<BundleOptions> = {
      embedAssets: true,
      compressionLevel: 6,
      optimizeAssets: true,
      generateChecksums: true,
      includeManifest: true,
      targetFormat: 'GLB',
      maxAssetSize: 50 * 1024 * 1024,
      chunkAssets: false,
    };

    this.performEnhancedExport(exportConfig, bundleOptions, 'GLB');
  }

  private performEnhancedExport(
    exportConfig: Partial<ExportConfig>,
    bundleOptions: Partial<BundleOptions>,
    format: 'GLTF' | 'GLB',
  ): void {
    console.log(`Starting ${format} export with bundling:`, {
      exportConfig,
      bundleOptions,
    });

    const scene = this.sceneCoreService.scene;
    if (!scene) {
      this.handleExportError('No scene available for export', format);
      return;
    }

    // Build serialization context
    this.buildSerializationContext(scene)
      .then((context) => {
        // First export scene to get GLTF document
        this.sceneExportService
          .exportScene(exportConfig)
          .pipe(
            // Then bundle with assets
            switchMap((exportResult: ExportResult) => {
              if (!exportResult.success || !exportResult.bundle) {
                throw new Error(
                  `Scene export failed: ${exportResult.errors.join(', ')}`,
                );
              }

              return this.assetBundlerService
                .bundleScene(
                  context,
                  exportResult.bundle.gltf,
                  exportConfig as ExportConfig,
                  bundleOptions,
                )
                .pipe(
                  map((bundleResult: BundleResult) => ({
                    exportResult,
                    bundleResult,
                  })),
                );
            }),
            takeUntil(this.destroy$),
          )
          .subscribe({
            next: ({ exportResult, bundleResult }) => {
              this.handleBundledExportResult(
                exportResult,
                bundleResult,
                format,
              );
            },
            error: (error) => {
              console.error(`${format} export with bundling failed:`, error);
              this.handleExportError(error, format);
            },
          });
      })
      .catch((error) => {
        this.handleExportError(
          `Failed to build serialization context: ${error.message}`,
          format,
        );
      });
  }

  private handleBundledExportResult(
    exportResult: ExportResult,
    bundleResult: BundleResult,
    format: string,
  ): void {
    console.log(`${format} export with bundling completed:`, {
      export: exportResult.metadata,
      bundle: {
        compressionRatio: bundleResult.compressionRatio,
        warnings: bundleResult.warnings,
        assetCount: bundleResult.manifest.assets.length,
        totalSize: bundleResult.manifest.totalSize,
      },
    });

    if (format === 'GLB') {
      // For GLB, use the bundled binary data
      this.downloadFile(
        bundleResult.data as ArrayBuffer,
        'model/gltf-binary',
        'glb',
      );
    } else {
      // For GLTF, handle multi-file bundle
      if (
        typeof bundleResult.data === 'object' &&
        !(bundleResult.data instanceof ArrayBuffer)
      ) {
        this.downloadMultiFileBundle(bundleResult.data, format);
      } else {
        this.downloadFile(
          bundleResult.data as ArrayBuffer,
          'model/gltf+json',
          'gltf',
        );
      }
    }

    // Show comprehensive export statistics
    this.displayExportStatistics(exportResult, bundleResult, format);

    // Show warnings if any
    if (bundleResult.warnings.length > 0) {
      console.warn(`${format} export warnings:`, bundleResult.warnings);
    }
  }

  private downloadFile(
    data: ArrayBuffer,
    mimeType: string,
    extension: string,
  ): void {
    const blob = new Blob([data], { type: mimeType });
    const url = URL.createObjectURL(blob);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `scene_export_${timestamp}.${extension}`;

    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setTimeout(() => URL.revokeObjectURL(url), 1000);
    console.log(`File downloaded: ${filename}`);
  }

  private downloadMultiFileBundle(
    files: { [filename: string]: ArrayBuffer | string },
    format: string,
  ): void {
    // For now, download main GLTF file - could be enhanced to create ZIP
    const mainFile = files['scene.gltf'];
    if (mainFile) {
      const data =
        typeof mainFile === 'string'
          ? new TextEncoder().encode(mainFile)
          : mainFile;
      this.downloadFile(data, 'model/gltf+json', 'gltf');

      console.log('Multi-file bundle contains:', Object.keys(files));
      console.warn(
        'Only main GLTF file downloaded. Full bundle download requires ZIP implementation.',
      );
    }
  }

  private displayExportStatistics(
    exportResult: ExportResult,
    bundleResult: BundleResult,
    format: string,
  ): void {
    const stats = {
      format,
      fileSize: this.formatFileSize(this.calculateDataSize(bundleResult.data)),
      compressionRatio: `${(bundleResult.compressionRatio * 100).toFixed(1)}%`,
      exportTime: `${exportResult.metadata.totalTime}ms`,
      triangles: exportResult.metadata.triangleCount,
      assets: bundleResult.manifest.assets.length,
      totalAssetSize: this.formatFileSize(bundleResult.manifest.totalSize),
      warnings: bundleResult.warnings.length,
      extensions: Object.keys(bundleResult.bundle.extensions || {}).length,
    };

    console.log('Export Statistics:', stats);
  }

  private calculateDataSize(
    data: ArrayBuffer | { [filename: string]: ArrayBuffer | string },
  ): number {
    if (data instanceof ArrayBuffer) {
      return data.byteLength;
    } else if (typeof data === 'object') {
      return Object.values(data).reduce((total, fileData) => {
        if (fileData instanceof ArrayBuffer) {
          return total + fileData.byteLength;
        } else if (typeof fileData === 'string') {
          return total + new TextEncoder().encode(fileData).length;
        }
        return total;
      }, 0);
    }
    return 0;
  }

  private async buildSerializationContext(
    scene: THREE.Scene,
  ): Promise<SerializationContext> {
    const objects: THREE.Object3D[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const materialSet = new Set<string>();
    const textureSet = new Set<string>();

    scene.traverse((object) => {
      if ((object as any).isUserModel || object instanceof THREE.Mesh) {
        objects.push(object);

        if (object instanceof THREE.Mesh) {
          const meshMaterials = Array.isArray(object.material)
            ? object.material
            : [object.material];

          meshMaterials.forEach((material) => {
            if (material && !materialSet.has(material.uuid)) {
              materials.push(material);
              materialSet.add(material.uuid);
              this.extractTexturesFromMaterial(material, textures, textureSet);
            }
          });
        }
      }
    });

    const nodeIndexMap = new Map<string, number>();
    const materialIndexMap = new Map<string, number>();
    const textureIndexMap = new Map<string, number>();

    objects.forEach((obj, index) => nodeIndexMap.set(obj.uuid, index));
    materials.forEach((mat, index) => materialIndexMap.set(mat.uuid, index));
    textures.forEach((tex, index) => textureIndexMap.set(tex.uuid, index));

    return {
      scene,
      objects,
      materials,
      textures,
      nodeIndexMap,
      materialIndexMap,
      textureIndexMap,
    };
  }

  /**
   * Extract textures from material
   */
  private extractTexturesFromMaterial(
    material: THREE.Material,
    textures: THREE.Texture[],
    textureSet: Set<string>,
  ): void {
    const textureProperties = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'aoMap',
      'emissiveMap',
      'bumpMap',
      'displacementMap',
    ];

    textureProperties.forEach((prop) => {
      const texture = (material as any)[prop];
      if (texture && texture.isTexture && !textureSet.has(texture.uuid)) {
        textures.push(texture);
        textureSet.add(texture.uuid);
      }
    });
  }

  /**
   * Get combined export progress (export + bundling)
   */
  public getCombinedProgress(): number {
    if (this.isExporting && this.isBundling) {
      // Show combined progress: 50% for export, 50% for bundling
      return Math.round(
        this.getExportProgressPercentage() * 0.5 + this.bundlingProgress * 0.5,
      );
    } else if (this.isExporting) {
      return this.getExportProgressPercentage();
    } else if (this.isBundling) {
      return this.bundlingProgress;
    }
    return 0;
  }

  /**
   * Get combined export status message
   */
  public getCombinedStatusMessage(): string {
    if (this.isBundling) {
      return 'Bundling assets...';
    } else if (this.exportProgress) {
      return this.exportProgress.message;
    }
    return '';
  }

  /**
   * Handle successful export result
   */
  private handleExportResult(result: ExportResult, format: string): void {
    if (result.success && result.data) {
      console.log(`${format} export completed successfully:`, result.metadata);

      // Create download link
      const blob = new Blob([result.data], {
        type: format === 'GLB' ? 'model/gltf-binary' : 'model/gltf+json',
      });
      const url = URL.createObjectURL(blob);

      // Generate filename with timestamp
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const extension = format.toLowerCase();
      const filename = `scene_export_${timestamp}.${extension}`;

      // Trigger download
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      // Clean up URL
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      // Show success message
      console.log(`${format} file downloaded: ${filename}`);
      console.log('Export statistics:', {
        fileSize: result.metadata.fileSize,
        triangles: result.metadata.triangleCount,
        assets: result.metadata.assetCount,
        compressionRatio: result.metadata.compressionRatio,
        exportTime: result.metadata.totalTime,
      });

      // Display warnings if any
      if (result.warnings.length > 0) {
        console.warn('Export warnings:', result.warnings);
      }
    } else {
      console.error(`${format} export failed:`, result.errors);
      this.handleExportError(result.errors.join(', '), format);
    }
  }

  /**
   * Handle export error
   */
  private handleExportError(error: any, format: string): void {
    const errorMessage =
      typeof error === 'string' ? error : error.message || 'Unknown error';
    console.error(`${format} export error:`, errorMessage);

    // Here you could show a toast notification or modal dialog
    // For now, we'll just log to console
    alert(`${format} export failed: ${errorMessage}`);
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
    if (this.isExporting) {
      this.sceneExportService.cancelExport();
    }
    // Note: AssetBundlerService doesn't have cancel method - could be added
    console.log('Export operation cancelled');
  }

  /**
   * Get export progress percentage for UI display
   */
  public getExportProgressPercentage(): number {
    return this.exportProgress?.progress || 0;
  }

  /**
   * Get current export stage message for UI display
   */
  public getExportStageMessage(): string {
    if (!this.exportProgress) return '';
    return this.exportProgress.message;
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
