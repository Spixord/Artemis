import { Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { BehaviorSubject } from 'rxjs';

@Injectable({
    providedIn: 'root',
})
export class MaterialXUniformService {
    currentMeshSubject = new BehaviorSubject<THREE.Mesh | null>(null);

    private uploadedFiles = new Map<string, File>();
    private pendingTexturePromises = new Set<Promise<void>>();

    private uniformNameCache = new Map<string, string>();

    get getUniformNameCache(): Map<string, string> {
        return this.uniformNameCache;
    }

    setUniformNames(pairs: [string, string][]): void {
        this.uniformNameCache = new Map(pairs);
    }

    hasPendingTextureLoads(): boolean {
        return this.pendingTexturePromises.size > 0;
    }

    storeUploadedFile(filename: string, file: File): void {
        this.uploadedFiles.set(filename, file);
    }

    getUploadedFile(filename: string): File | undefined {
        return this.uploadedFiles.get(filename);
    }

    clearUploadedFiles(): void {
        this.uploadedFiles.clear();
    }

    loadMaterialTextures(
        list: { key: string; file: string }[],
        textureLoader: THREE.TextureLoader,
    ): Record<string, THREE.Texture> {
        const out: Record<string, THREE.Texture> = {};
        for (const { key, file: value } of list) {
            const uploadedFile = this.getUploadedFile(value);
            const texturePath = uploadedFile ? URL.createObjectURL(uploadedFile) : value;

            const cached = !uploadedFile && THREE.Cache.get(texturePath);
            if (cached) {
                out[key] = cached;
                continue;
            }

            let resolveLoad!: () => void;
            const loadPromise = new Promise<void>((res) => (resolveLoad = res));
            this.pendingTexturePromises.add(loadPromise);

            const texture = textureLoader.load(
                texturePath,
                (loaded) => {
                    loaded.needsUpdate = true;
                    if (!uploadedFile) {
                        THREE.Cache.add(texturePath, loaded);
                    }
                    resolveLoad();
                },
                undefined,
                () => resolveLoad(),
            );
            loadPromise.finally(() => this.pendingTexturePromises.delete(loadPromise));

            out[key] = texture;
        }
        return out;
    }
}
