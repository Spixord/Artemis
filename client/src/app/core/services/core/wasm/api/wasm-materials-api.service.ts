import { inject, Injectable } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { WasmInvokerService } from '@core/errors/services/wasm-invoker.service';
import { ArtemisRendererInstance } from '@services/core/wasm/wasm-module.types';

@Injectable({
    providedIn: 'root',
})
export class WasmMaterialsApiService {
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmInvokerService = inject(WasmInvokerService);

    private get api(): ArtemisRendererInstance {
        return this.wasmLoaderService.getRenderer();
    }

    uploadMaterialShader(materialId: number, fragmentWgsl: string, manifestJson: string): void {
        this.wasmInvokerService.call('materials.uploadMaterialShader', () =>
            this.api.upload_material_shader(materialId, fragmentWgsl, manifestJson),
        );
    }

    updateMaterialUniformF32(materialId: number, name: string, value: number): void {
        this.wasmInvokerService.call('materials.updateMaterialF32', () =>
            this.api.update_material_f32(materialId, name, value),
        );
    }

    updateMaterialUniformVec3(materialId: number, name: string, value: [number, number, number]): void {
        this.wasmInvokerService.call('materials.updateMaterialUniformVec3', () =>
            this.api.update_material_vec3(materialId, name, value[0], value[1], value[2]),
        );
    }

    updateMaterialLightData(materialId: number, data: Uint8Array): void {
        this.wasmInvokerService.call('materials.updateMaterialLightData', () =>
            this.api.update_material_light_data(materialId, data),
        );
    }

    updateMaterialLightCount(materialId: number, count: number): void {
        this.wasmInvokerService.call('materials.updateMaterialLightCount', () =>
            this.api.update_material_light_count(materialId, count),
        );
    }

    updateMaterialEnvMatrix(materialId: number, matrix: ArrayLike<number>): void {
        this.wasmInvokerService.call('materals.updateMaterialEnvMatrix', () =>
            this.api.update_material_env_matrix(materialId, Float32Array.from(matrix)),
        );
    }

    updateMaterialEnvIntensity(materialId: number, intensity: number): void {
        this.wasmInvokerService.call('materials.updateMaterialEnvIntensity', () =>
            this.api.update_material_env_intensity(materialId, intensity),
        );
    }

    updateMaterialEnvMips(materialId: number, mips: number): void {
        this.wasmInvokerService.call('materials.updateMaterialEnvMips', () =>
            this.api.update_material_env_mips(materialId, mips),
        );
    }

    updateMaterialEnvSamples(materialId: number, samples: number): void {
        this.wasmInvokerService.call('materials.updateMaterialEnvSamples', () =>
            this.api.update_material_env_samples(materialId, samples),
        );
    }

    updateMaterialRefractionTwoSided(materialId: number, enabled: boolean): void {
        this.wasmInvokerService.call('materials.updateMaterialRefractionTwoSided', () =>
            this.api.update_material_refraction_two_sided(materialId, enabled ? 1 : 0),
        );
    }

    updateMaterialViewPosition(materialId: number, position: [number, number, number]): void {
        this.wasmInvokerService.call('materials.updateMaterialViewPosition', () =>
            this.api.update_material_view_position(materialId, position[0], position[1], position[2]),
        );
    }

    updateMaterialTextureRgba16f(
        materialId: number,
        name: string,
        data: Uint8Array,
        width: number,
        height: number,
    ): void {
        this.wasmInvokerService.call('materials.updateMaterialTextureRgba16f', () =>
            this.api.update_material_texture_rgba16f(materialId, name, data, width, height),
        );
    }

    debugDumpMaterial(materialId: number): Promise<void> {
        return this.wasmInvokerService.callAsync('material.debugDump', () => this.api.debug_dump_material(materialId));
    }
}
