// src/app/materialx/services/materialx-wasm.service.ts
import { inject, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import GenShaderModuleFactory from '../../../assets/wasm/JsMaterialXGenShader.js';
import { MaterialXLightsService } from '@app/materialx/services/materialx-lights.service';
import { SceneCoreService } from '@services/scene-core.service';

@Injectable({
  providedIn: 'root',
})
export class MaterialXWasmService {
  private genShaderModule: any;
  public genContext: any = null;
  public gen: any = null;
  private stdlib: any;
  private moduleSubject = new BehaviorSubject<any | null>(null);
  private documentSubject = new BehaviorSubject<any | null>(null);
  private readonly materialXLightsService = inject(MaterialXLightsService);
  private readonly sceneCoreService = inject(SceneCoreService);

  get module(): any | null {
    return this.moduleSubject.value;
  }

  get getDocument(): any | null {
    return this.documentSubject.value;
  }

  public setDocument(value: any): void {
    this.documentSubject.next(value);
  }

  async initialize(): Promise<void> {
    if (this.moduleSubject.value) {
      return;
    }

    try {
      // Load MaterialX WASM modules
      await this.loadWasmModules();

      // Initialize standard libraries
      await this.initializeStandardLibraries();

      console.log('MaterialX WASM modules initialized successfully');
    } catch (error) {
      const errorMessage = `Failed to initialize MaterialX WASM: ${error}`;
      console.error(errorMessage);
      throw error;
    }
  }

  private async loadWasmModules(): Promise<void> {
    try {
      this.genShaderModule = await GenShaderModuleFactory({
        locateFile: (path: string) => `/assets/wasm/${path}`,
      });
      this.moduleSubject.next(this.genShaderModule);
    } catch (error) {
      throw new Error(`Failed to load WASM modules: ${error}`);
    }
  }

  private async initializeStandardLibraries(): Promise<void> {
    const module = this.moduleSubject.value;
    if (!module) throw new Error('MaterialX module not initialized');

    try {
      this.gen = module.EsslShaderGenerator.create();
      this.genContext = new module.GenContext(this.gen);

      this.stdlib = module.loadStandardLibraries(this.genContext);
      this.setDocument(this.createDocument());
      const radianceTexture =
        await this.materialXLightsService.initializeLighting(
          this.module,
          this.getDocument,
          this.genContext,
          this.sceneCoreService.renderer,
        );
      this.sceneCoreService.setBackground(radianceTexture);
    } catch (error) {
      console.error('Error loading standard libraries:', error);
      throw error;
    }
  }

  createDocument(): any {
    const module = this.moduleSubject.value;
    if (!module) throw new Error('MaterialX module not initialized');

    const doc = module.createDocument();
    if (this.stdlib) {
      doc.setDataLibrary(this.stdlib);
    }
    return doc;
  }

  public initDefaultConfig(): void {
    const mx = this.module;
    if (!mx) {
      throw new Error('Wasm module not initialized');
    }
    const doc = this.getDocument;
    const surfaceNode = doc.addNode(
      'standard_surface',
      'surface',
      'surfaceshader',
    );
    const materialNode = doc.addMaterialNode(
      doc.createValidChildName('M_Default'),
    );
    const surfaceShaderInput = materialNode.addInput(
      'surfaceshader',
      'surfaceshader',
    );
    surfaceShaderInput.setConnectedNode(surfaceNode);
    doc.addLook('L_Default');
  }
}
