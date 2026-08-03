import { inject, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import GenShaderModuleFactory from '@assets/wasm/JsMaterialXGenShader.js';
import { MaterialXLightsService } from '@core/domains/materialx/services/materialx-lights.service';
import { SceneCoreService } from '@services/scene/scene-core.service';

/**
 * Service for managing MaterialX WASM module initialization and document creation
 * Handles loading of WASM modules, standard libraries, and integration with lighting and scene services
 */
@Injectable({
    providedIn: 'root',
})
export class MaterialXWasmService {
    private genShaderModule: any;
    genContext: any = null;
    gen: any = null;
    private stdlib: any;
    private moduleSubject = new BehaviorSubject<any | null>(null);
    private documentSubject = new BehaviorSubject<any | null>(null);
    private readonly materialXLightsService = inject(MaterialXLightsService);
    private readonly sceneCoreService = inject(SceneCoreService);

    /**
     * Get the MaterialX WASM module instance
     * @returns The loaded MaterialX module or null if not initialized
     */
    get module(): any | null {
        return this.moduleSubject.value;
    }

    /**
     * Get the current MaterialX document
     * @returns The active MaterialX document or null if not created
     */
    get getDocument(): any | null {
        return this.documentSubject.value;
    }

    /**
     * Set the current MaterialX document
     * Updates the document subject with a new document instance
     * @param value - The MaterialX document to set
     */
    setDocument(value: any): void {
        this.documentSubject.next(value);
    }

    /**
     * Initialize the MaterialX WASM service
     * Loads WASM modules and standard libraries if not already initialized
     * Sets up shader generation context and integrates with lighting system
     * @throws Error if WASM module loading or initialization fails
     */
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

    /**
     * Load MaterialX WASM modules from the assets directory
     * Configures the WASM file location and initializes the shader generation module
     * @throws Error if WASM module loading fails
     * @private
     */
    private async loadWasmModules(): Promise<void> {
        try {
            this.genShaderModule = await GenShaderModuleFactory({
                locateFile: (path: string) => `/editor/assets/wasm/${path}`,
            });
            this.moduleSubject.next(this.genShaderModule);
        } catch (error) {
            throw new Error(`Failed to load WASM modules: ${error}`);
        }
    }

    /**
     * Initialize MaterialX standard libraries and shader generation context
     * Creates ESSL shader generator, loads standard library, and sets up lighting
     * Also configures the scene background with the generated radiance texture
     * @throws Error if module is not initialized or library loading fails
     * @private
     */
    private async initializeStandardLibraries(): Promise<void> {
        const module = this.moduleSubject.value;
        if (!module) {
            throw new Error('MaterialX module not initialized');
        }

        try {
            this.gen = module.WgslShaderGenerator.create();
            this.genContext = new module.GenContext(this.gen);

            this.stdlib = module.loadStandardLibraries(this.genContext);
            this.setDocument(this.createDocument());
            // const radianceTexture = await this.materialXLightsService.initializeLighting(
            //     this.module,
            //     this.getDocument,
            //     this.genContext,
            //     this.sceneCoreService.renderer,
            // );

            this.sceneCoreService.scene.userData['isRealBg'] = false;
            // this.sceneCoreService.setBackground(radianceTexture);
        } catch (error) {
            console.error('Error loading standard libraries:', error);
            throw error;
        }
    }

    /**
     * Create a new MaterialX document with standard library data
     * Documents are used to define materials, shaders, and node graphs
     * @returns A new MaterialX document instance with standard library attached
     * @throws Error if MaterialX module is not initialized
     */
    createDocument(): any {
        const module = this.moduleSubject.value;
        if (!module) {
            throw new Error('MaterialX module not initialized');
        }

        const doc = module.createDocument();
        if (this.stdlib) {
            doc.setDataLibrary(this.stdlib);
        }
        return doc;
    }
}
