import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, from, Observable, throwError } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { GLTFExtendedExporterService } from '@services/export/gltf-extended-exporter.service';
import { AssetBundlerService } from '@services/export/asset-bundler.service';
import { ExportConfig, SceneBundle } from '@interfaces/scene-format';

export interface ExportProgress {
  stage: 'PREPARING' | 'EXPORTING' | 'BUNDLING' | 'COMPLETE' | 'ERROR';
  progress: number; // 0-100
  message: string;
}

export interface ExportResult {
  success: boolean;
  data?: ArrayBuffer | SceneBundle;
  errors: string[];
  warnings: string[];
  fileSize: number;
  totalTime: number;
}

@Injectable({
  providedIn: 'root',
})
export class SceneExportService {
  private readonly sceneCore = inject(SceneCoreService);
  private readonly gltfExporter = inject(GLTFExtendedExporterService);
  private readonly bundler = inject(AssetBundlerService);

  private readonly exportProgress = new BehaviorSubject<ExportProgress | null>(
    null,
  );
  public exportProgress$ = this.exportProgress.asObservable();

  private readonly isExporting = new BehaviorSubject<boolean>(false);
  public isExporting$ = this.isExporting.asObservable();

  /**
   * Main export API - the single entry point from UI
   */
  public exportScene(config?: Partial<ExportConfig>): Observable<ExportResult> {
    const finalConfig = this.getDefaultConfig(config);
    return this.performExport(finalConfig);
  }

  public exportAsGLB(config?: Partial<ExportConfig>): Observable<ExportResult> {
    return this.exportScene({
      ...config,
      format: 'GLB',
      embedAssets: true,
    });
  }

  public exportAsGLTF(
    config?: Partial<ExportConfig>,
  ): Observable<ExportResult> {
    return this.exportScene({
      ...config,
      format: 'GLTF',
      embedAssets: false,
    });
  }

  /**
   * Cancel current export operation
   */
  public cancelExport(): void {
    if (this.isExporting.value) {
      this.updateProgress('ERROR', 0, 'Export cancelled');
      this.isExporting.next(false);
      this.exportProgress.next(null);
    }
  }

  private performExport(config: ExportConfig): Observable<ExportResult> {
    const startTime = Date.now();

    return from(this.executeExport(config, startTime)).pipe(
      catchError((error) => {
        console.error('Export failed:', error);
        this.updateProgress('ERROR', 0, `Export failed: ${error.message}`);

        return throwError(() => ({
          success: false,
          errors: [error.message],
          warnings: [],
          fileSize: 0,
          totalTime: Date.now() - startTime,
        }));
      }),
      finalize(() => {
        this.isExporting.next(false);
        setTimeout(() => this.exportProgress.next(null), 2000);
      }),
    );
  }

  private async executeExport(
    config: ExportConfig,
    startTime: number,
  ): Promise<ExportResult> {
    this.isExporting.next(true);

    const scene = this.sceneCore.scene;
    if (!scene) {
      throw new Error('No scene available for export');
    }

    try {
      this.updateProgress('PREPARING', 10, 'Preparing scene data...');

      this.updateProgress('EXPORTING', 30, 'Generating glTF data...');
      const exportResult = await this.gltfExporter.export(scene, config);

      this.updateProgress('BUNDLING', 70, 'Creating scene bundle...');
      const finalData = await this.bundler.createSceneBundle(
        exportResult.gltfJson,
        exportResult.assetBlobs,
        config,
      );

      this.updateProgress('COMPLETE', 100, 'Export completed');

      const endTime = Date.now();
      const fileSize =
        finalData instanceof ArrayBuffer
          ? finalData.byteLength
          : JSON.stringify(finalData).length;

      return {
        success: true,
        data: finalData,
        errors: [],
        warnings: [],
        fileSize,
        totalTime: endTime - startTime,
      };
    } catch (error) {
      throw error;
    }
  }

  private getDefaultConfig(override?: Partial<ExportConfig>): ExportConfig {
    const defaults: ExportConfig = {
      format: 'GLB',
      embedAssets: true,
      includeExtensions: ['metadata', 'hierarchy'],
      maxTextureSize: 2048,
      enableDraco: false,
    };

    return { ...defaults, ...override };
  }

  private updateProgress(
    stage: ExportProgress['stage'],
    progress: number,
    message: string,
  ): void {
    this.exportProgress.next({
      stage,
      progress: Math.min(100, Math.max(0, progress)),
      message,
    });
  }
}
