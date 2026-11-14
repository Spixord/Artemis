import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { RGBELoader } from 'three-stdlib';
import { BehaviorSubject } from 'rxjs';
import {
    Sh3ColorCoeffs,
    SphericalHarmonicsService,
} from '@core/domains/materialx/services/spherical-harmonics.service';
import { MX_TASK, MxLightDataDto, MxLightParams } from '@workers/materialx/materialx-worker.types';
import { MaterialXWorkerClient } from '@core/domains/materialx/services/materialx-worker-client.service';

/**
 * Service for managing MaterialX lighting integration with Three.js
 * Handles HDR environment map loading, light extraction, and MaterialX light setup
 */
@Injectable({
    providedIn: 'root',
})
export class MaterialXLightsService {
    private readonly IRRADIANCE_MAP_HEIGHT = 128;
    private readonly IRRADIANCE_MAP_WIDTH = 256;
    private readonly IDEAL_ENV_MAP_RADIANCE = 6.0;
    private readonly MAX_ENV_TEXEL_RADIANCE = 100000;
    private readonly ENV_MAP_SPLIT_RADIANCE = 16.0;
    private readonly HDR_PATH = 'assets/hdri/default-2k.hdr';
    private defaultRadianceTexture: any = null;
    private defaultIrradianceTexture: any = null;
    private defaultLightData: any = null;
    private defaultLights: any = null;
    private defaultLoadedTexture: any = null;
    private lights: any = null;
    private lightData: any = null;
    private radianceTexture: any = null;
    private irradianceTexture: any = null;
    private lightParamsSubject = new BehaviorSubject<{
        direction: THREE.Vector3;
        color: THREE.Color;
        intensity: number;
    } | null>(null);

    lightParams$ = this.lightParamsSubject.asObservable();
    private defaultLightParams: MxLightParams | null = null;

    private readonly sphericalHarmonicsService = inject(SphericalHarmonicsService);
    private readonly client = inject(MaterialXWorkerClient);

    /**
     * Get the array of MaterialX light nodes
     * @returns Array of MaterialX light nodes or null if not initialized
     */
    get getLights(): any | null {
        return this.lights;
    }

    /**
     * Get the processed light data array
     * @returns Array of light data objects containing type, direction, color, and intensity
     */
    get getLightData(): any | null {
        return this.lightData;
    }

    /**
     * Get the radiance texture for environment reflections
     * @returns Radiance texture or null if not initialized
     */
    get getRadianceTexture(): any | null {
        return this.radianceTexture;
    }

    /**
     * Get the irradiance texture for diffuse lighting
     * @returns Irradiance texture or null if not initialized
     */
    get getIrradianceTexture(): any | null {
        return this.irradianceTexture;
    }

    restoreDefaultLighting(): {
        radianceTexture: any;
        irradianceTexture: any;
        lightData: any;
        lights: any;
        loadedTexture: any;
    } {
        this.radianceTexture = this.defaultRadianceTexture;
        this.irradianceTexture = this.defaultIrradianceTexture;
        this.lightData = this.defaultLightData;
        this.lights = this.defaultLights;

        if (this.defaultLightParams) {
            void this.client.run(MX_TASK.SETUP_LIGHTS, this.defaultLightParams, { label: 'Restoring lighting' });
        }

        return {
            radianceTexture: this.radianceTexture,
            irradianceTexture: this.irradianceTexture,
            lightData: this.lightData,
            lights: this.lights,
            loadedTexture: this.defaultLoadedTexture,
        };
    }

    /**
     * Initialize the complete lighting system from HDR environment map
     * Loads HDR, extracts light parameters, creates MaterialX lights, and generates IBL textures
     * @param mx - MaterialX library instance
     * @param document - MaterialX document to import lights into
     * @param genContext - Shader generation context for light registration
     * @param renderer - Three.js WebGL renderer for texture processing
     * @param scene - Three.js scene to add lights to
     * @returns Promise resolving to the prepared radiance texture
     */
    async initializeLighting(renderer: THREE.WebGPURenderer, customHdrPath?: string): Promise<any> {
        const hdrPath = customHdrPath || this.HDR_PATH;
        const loader = new RGBELoader();
        const loadedTexture: any = await new Promise((resolve, reject) => {
            loader.load(hdrPath, resolve, undefined, reject);
        });

        let envRadianceMap = this.convertToFloat32(loadedTexture.image.data);
        const width = loadedTexture.image.width;
        const height = loadedTexture.image.height;

        envRadianceMap = this.sphericalHarmonicsService.normalizeEnvironment(
            envRadianceMap,
            width,
            height,
            this.IDEAL_ENV_MAP_RADIANCE,
            this.MAX_ENV_TEXEL_RADIANCE,
        );

        const splitData = this.sphericalHarmonicsService.splitDirectLight(
            envRadianceMap,
            width,
            height,
            this.ENV_MAP_SPLIT_RADIANCE,
        );
        envRadianceMap = splitData.indirectMap;

        const shIrradiance: Sh3ColorCoeffs = this.sphericalHarmonicsService.projectEnvironment(
            envRadianceMap,
            width,
            height,
            true,
        );

        const envIrradianceMap = this.sphericalHarmonicsService.renderEnvironment(
            shIrradiance,
            this.IRRADIANCE_MAP_WIDTH,
            this.IRRADIANCE_MAP_HEIGHT,
        );

        const lightParams = {
            direction: new THREE.Vector3(
                splitData.lightParams.direction.x,
                splitData.lightParams.direction.y,
                splitData.lightParams.direction.z,
            ),
            color: new THREE.Color(
                splitData.lightParams.color.r,
                splitData.lightParams.color.g,
                splitData.lightParams.color.b,
            ),
            intensity: splitData.lightParams.intensity,
        };

        this.lightParamsSubject.next(lightParams);

        const workerParams: MxLightParams = {
            direction: [lightParams.direction.x, lightParams.direction.y, lightParams.direction.z],
            color: [lightParams.color.r, lightParams.color.g, lightParams.color.b],
            intensity: lightParams.intensity,
        };
        const res = await this.client.run<MxLightParams, { lightData: MxLightDataDto[] }>(
            MX_TASK.SETUP_LIGHTS,
            workerParams,
            { label: 'Setting up lights' },
        );
        const rotation = this.getLightRotation();
        this.lightData = res.lightData.map((l) => ({
            type: l.type,
            direction: new THREE.Vector3(...l.direction).transformDirection(rotation),
            color: new THREE.Vector3(...l.color),
            intensity: l.intensity,
        }));
        this.lights = this.lightData;

        this.irradianceTexture = this.prepareEnvTexture(
            envIrradianceMap,
            this.IRRADIANCE_MAP_WIDTH,
            this.IRRADIANCE_MAP_HEIGHT,
            THREE.RGBAFormat,
            THREE.FloatType,
            renderer,
        );

        this.radianceTexture = this.prepareEnvTexture(
            envRadianceMap,
            width,
            height,
            THREE.RGBAFormat,
            THREE.FloatType,
            renderer,
        );

        loadedTexture.mapping = THREE.EquirectangularReflectionMapping;

        if (!customHdrPath) {
            this.defaultLightParams = workerParams;
            this.defaultRadianceTexture = this.radianceTexture;
            this.defaultIrradianceTexture = this.irradianceTexture;
            this.defaultLightData = this.lightData;
            this.defaultLights = this.lights;
            this.defaultLoadedTexture = loadedTexture;
        }

        return loadedTexture;
    }

    convertToFloat32(envMap: any) {
        if (envMap instanceof Uint16Array) {
            const float32Data = new Float32Array(envMap.length);
            for (let i = 0; i < envMap.length; i++) {
                const h = envMap[i];
                const s = (h & 0x8000) >> 15;
                const e = (h & 0x7c00) >> 10;
                const f = h & 0x03ff;

                if (e === 0) {
                    float32Data[i] = (s ? -1 : 1) * Math.pow(2, -14) * (f / Math.pow(2, 10));
                } else if (e === 0x1f) {
                    float32Data[i] = f ? NaN : (s ? -1 : 1) * Infinity;
                } else {
                    float32Data[i] = (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / Math.pow(2, 10));
                }
            }
            envMap = float32Data;
        }
        return envMap;
    }

    /**
     * Prepare environment texture with MaterialX-compatible settings
     * Configures texture wrapping, filtering, and mipmaps for environment mapping
     * @param texture - Source texture to prepare
     * @param capabilities - WebGL renderer capabilities for optimal settings
     * @returns Configured DataTexture ready for MaterialX use
     */
    private prepareEnvTexture(
        data: any,
        width: any,
        height: any,
        format: any,
        type: any,
        renderer: THREE.WebGPURenderer,
    ) {
        const newTexture = new THREE.DataTexture(data, width, height, format, type);
        newTexture.wrapS = THREE.RepeatWrapping;
        newTexture.anisotropy = renderer.getMaxAnisotropy();
        newTexture.minFilter = THREE.LinearMipmapLinearFilter;
        newTexture.magFilter = THREE.LinearFilter;
        newTexture.generateMipmaps = true;
        newTexture.needsUpdate = true;

        return newTexture;
    }

    /**
     * Return the global light rotation matrix
     * Applies a 90-degree Y-axis rotation for light coordinate system alignment
     * @returns 4x4 rotation matrix for light transformations
     */
    getLightRotation() {
        return new THREE.Matrix4().makeRotationY(Math.PI / 2);
    }

    /**
     * Update MaterialX light data from a Three.js directional light
     * Synchronizes MaterialX light parameters with Three.js light state
     * @param threeLight - Three.js DirectionalLight to sync from
     */
    updateLightFromThreeJS(threeLight: THREE.DirectionalLight): void {
        if (!this.lightData || this.lightData.length === 0) {
            return;
        }

        const direction = new THREE.Vector3().copy(threeLight.position).normalize().negate();

        this.lightData[0].direction = direction;
        this.lightData[0].color = new THREE.Vector3(threeLight.color.r, threeLight.color.g, threeLight.color.b);
        this.lightData[0].intensity = threeLight.intensity;
    }
}
