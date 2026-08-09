import { Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { BehaviorSubject } from 'rxjs';

@Injectable({
    providedIn: 'root',
})
export class MaterialXUniformService {
    private readonly IMAGE_PROPERTY_SEPARATOR = '_';
    private readonly UADDRESS_MODE_SUFFIX = this.IMAGE_PROPERTY_SEPARATOR + 'uaddressmode';
    private readonly VADDRESS_MODE_SUFFIX = this.IMAGE_PROPERTY_SEPARATOR + 'vaddressmode';
    private readonly FILTER_TYPE_SUFFIX = this.IMAGE_PROPERTY_SEPARATOR + 'filtertype';
    currentMeshSubject = new BehaviorSubject<THREE.Mesh | null>(null);

    private uploadedFiles = new Map<string, File>();
    private pendingTexturePromises = new Set<Promise<void>>();

    private uniformNameCache = new Map<string, string>();

    get getUniformNameCache(): Map<string, string> {
        return this.uniformNameCache;
    }

    hasPendingTextureLoads(): boolean {
        return this.pendingTexturePromises.size > 0;
    }

    // Add these static methods
    storeUploadedFile(filename: string, file: File): void {
        this.uploadedFiles.set(filename, file);
    }

    getUploadedFile(filename: string): File | undefined {
        return this.uploadedFiles.get(filename);
    }

    clearUploadedFiles(): void {
        this.uploadedFiles.clear();
    }

    /**
     * Get Three uniform from MaterialX vector
     * @param {any} value
     * @param {any} dimension
     * @returns {THREE.Uniform}
     */
    fromVector(value: any, dimension: any) {
        let outValue;
        if (value) {
            outValue = value.data();
        } else {
            outValue = [];
            for (let i = 0; i < dimension; ++i) {
                outValue.push(0.0);
            }
        }

        return outValue;
    }

    /**
     * Get Three uniform from MaterialX matrix
     * @param {mx.matrix} matrix
     * @param {mx.matrix.size} dimension
     */
    fromMatrix(matrix: any, dimension: any) {
        const vec = [];
        if (matrix) {
            for (let i = 0; i < matrix.numRows(); ++i) {
                for (let k = 0; k < matrix.numColumns(); ++k) {
                    vec.push(matrix.getItem(i, k));
                }
            }
        } else {
            for (let i = 0; i < dimension; ++i) {
                vec.push(0.0);
            }
        }

        return vec;
    }

    /**
     * Get Three uniform from MaterialX value
     * @param {mx.Uniform.type} type
     * @param {mx.Uniform.value} value
     * @param {mx.Uniform.name} name
     * @param {mx.Uniforms} uniforms
     * @param {THREE.textureLoader} textureLoader
     * @param flipY
     */
    convertToThreeUniform(type: any, value: any, name: any, uniforms: any, textureLoader: any, flipY: boolean) {
        let outValue;
        switch (type) {
            case 'float':
            case 'integer':
            case 'boolean':
                outValue = value;
                break;
            case 'vector2':
                outValue = this.fromVector(value, 2);
                break;
            case 'vector3':
            case 'color3':
                outValue = this.fromVector(value, 3);
                break;
            case 'vector4':
            case 'color4':
                outValue = this.fromVector(value, 4);
                break;
            case 'matrix33':
                outValue = this.fromMatrix(value, 9);
                break;
            case 'matrix44':
                outValue = this.fromMatrix(value, 16);
                break;
            case 'filename':
                if (value) {
                    let texturePath = value;
                    let checkCache = true;

                    const uploadedFile = this.getUploadedFile(value);
                    if (uploadedFile) {
                        texturePath = URL.createObjectURL(uploadedFile);
                        checkCache = false;
                    }

                    const cachedTexture = checkCache && THREE.Cache.get(texturePath);
                    if (cachedTexture) {
                        outValue = cachedTexture;
                    } else {
                        let resolveLoad: () => void;
                        let rejectLoad: (e?: any) => void;
                        const loadPromise = new Promise<void>((res, rej) => {
                            resolveLoad = res;
                            rejectLoad = rej;
                        });
                        this.pendingTexturePromises.add(loadPromise);

                        const texture = textureLoader.load(
                            texturePath,
                            (loadedTexture: THREE.Texture) => {
                                loadedTexture.needsUpdate = true;
                                if (checkCache) {
                                    THREE.Cache.add(texturePath, loadedTexture);
                                }
                                resolveLoad();
                            },
                            undefined,
                            (error: any) => {
                                rejectLoad(error);
                            },
                        );

                        this.setTextureParameters(texture, name, uniforms, flipY);

                        loadPromise.finally(() => this.pendingTexturePromises.delete(loadPromise));

                        outValue = texture;
                    }
                }
                break;
            default:
                outValue = null;
        }

        return outValue;
    }

    updateObjectUniforms(child: any, material: any, camera: any) {
        if (!child || !material || !camera) {
            return;
        }
        const uniforms = material.uniforms;
        if (!uniforms) {
            return;
        }

        uniforms.u_worldMatrix.value = child.matrixWorld;
        uniforms.u_viewProjectionMatrix.value = new THREE.Matrix4().multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
        );

        if (uniforms.u_viewPosition) {
            uniforms.u_viewPosition.value = camera.getWorldPosition(new THREE.Vector3());
        }

        if (uniforms.u_worldInverseTransposeMatrix) {
            uniforms.u_worldInverseTransposeMatrix.value = new THREE.Matrix4().setFromMatrix3(
                new THREE.Matrix3().getNormalMatrix(child.matrixWorld),
            );
        }

        material.uniformsNeedUpdate = true;
    }

    // updateLightUniforms(material: THREE.NodeMaterial, object: THREE.Mesh, lightData: any[]): void {
    //     const uniforms = material.uniforms;
    //     if (!uniforms['u_lightData'] || !lightData.length) {
    //         return;
    //     }
    //
    //     // Create updated light data relative to this object's world position
    //     const updatedLightData = lightData.map((light) => {
    //         if (light.type === 1) {
    //             // Directional light type
    //             // For directional lights, direction stays the same regardless of object position
    //             return {
    //                 type: light.type,
    //                 direction: light.direction,
    //                 color: light.color,
    //                 intensity: light.intensity,
    //             };
    //         }
    //         // Add other light types here if needed
    //         return light;
    //     });
    //
    //     uniforms['u_lightData'].value = updatedLightData;
    // }

    /**
     * Get Three wrapping mode
     * @param {mx.TextureFilter.wrap} mode
     * @returns {THREE.Wrapping}
     */
    getWrapping(mode: any) {
        let wrap;
        switch (mode) {
            case 1:
                wrap = THREE.ClampToEdgeWrapping;
                break;
            case 2:
                wrap = THREE.RepeatWrapping;
                break;
            case 3:
                wrap = THREE.MirroredRepeatWrapping;
                break;
            default:
                wrap = THREE.RepeatWrapping;
                break;
        }
        return wrap;
    }

    /**
     * Get Three minification filter
     * @param {mx.TextureFilter.minFilter} type
     * @param {mx.TextureFilter.generateMipmaps} generateMipmaps
     */
    getMinFilter(type: any, generateMipmaps: any) {
        let filterType: any = generateMipmaps ? THREE.LinearMipMapLinearFilter : THREE.LinearFilter;
        if (type === 0) {
            filterType = generateMipmaps ? THREE.NearestMipMapNearestFilter : THREE.NearestFilter;
        }
        return filterType;
    }

    /**
     * Set Three texture parameters
     * @param {THREE.Texture} texture
     * @param {mx.Uniform.name} name
     * @param {mx.Uniforms} uniforms
     * @param flipY
     * @param {mx.TextureFilter.generateMipmaps} generateMipmaps
     */
    setTextureParameters(texture: any, name: any, uniforms: any, flipY = true, generateMipmaps = true) {
        // Create a 1x1 black pixel as placeholder to prevent warnings
        if (!texture.image) {
            const canvas = document.createElement('canvas');
            canvas.width = 1;
            canvas.height = 1;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = 'black';
            ctx.fillRect(0, 0, 1, 1);
            texture.image = canvas;
        }

        const idx = name.lastIndexOf(this.IMAGE_PROPERTY_SEPARATOR);
        const base = name.substring(0, idx) || name;

        texture.generateMipmaps = generateMipmaps;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.magFilter = THREE.LinearFilter;
        texture.flipY = flipY;

        if (uniforms.find(base + this.UADDRESS_MODE_SUFFIX)) {
            const uaddressmode = uniforms
                .find(base + this.UADDRESS_MODE_SUFFIX)
                .getValue()
                .getData();
            texture.wrapS = this.getWrapping(uaddressmode);
        }

        if (uniforms.find(base + this.VADDRESS_MODE_SUFFIX)) {
            const vaddressmode = uniforms
                .find(base + this.VADDRESS_MODE_SUFFIX)
                .getValue()
                .getData();
            texture.wrapT = this.getWrapping(vaddressmode);
        }

        const filterType = uniforms.find(base + this.FILTER_TYPE_SUFFIX)
            ? uniforms.get(base + this.FILTER_TYPE_SUFFIX).value
            : -1;
        texture.minFilter = this.getMinFilter(filterType, generateMipmaps);
    }

    /**
     * Get uniform values for a shader
     * @param {mx.shaderStage} shaderStage
     * @param {THREE.TextureLoader} textureLoader
     * @param flipY
     * @param cacheUniforms
     */
    getUniformValues(shaderStage: any, textureLoader: any, flipY: boolean, cacheUniforms = false) {
        if (cacheUniforms) {
            this.uniformNameCache = new Map<string, string>();
        }

        const threeUniforms: any = {};

        const uniformBlocks: any[] = Object.values(shaderStage.getUniformBlocks());
        const raw = shaderStage.getUniformBlocks();
        uniformBlocks.forEach((uniforms) => {
            if (!uniforms.empty()) {
                for (let i = 0; i < uniforms.size(); ++i) {
                    const variable = uniforms.get(i);
                    const value = variable.getValue()?.getData();
                    const name = variable.getVariable();

                    if (cacheUniforms) {
                        const path = variable.getPath();
                        if (path) {
                            this.uniformNameCache.set(path, name);
                        }
                    }

                    threeUniforms[name] = new THREE.Uniform(
                        this.convertToThreeUniform(
                            variable.getType().getName(),
                            value,
                            name,
                            uniforms,
                            textureLoader,
                            flipY,
                        ),
                    );
                }
            }
        });

        return threeUniforms;
    }

    collectMaterialTextures(pixelStage: any, textureLoader: THREE.TextureLoader): Record<string, THREE.Texture> {
        const out: Record<string, THREE.Texture> = {};
        const uniformBlocks: any[] = Object.values(pixelStage.getUniformBlocks());

        for (const uniforms of uniformBlocks) {
            if (uniforms.empty()) {
                continue;
            }
            for (let i = 0; i < uniforms.size(); ++i) {
                const variable = uniforms.get(i);
                if (variable.getType().getName() !== 'filename') {
                    continue;
                }

                const value = variable.getValue()?.getData();
                if (!value) {
                    continue;
                }

                const name: string = variable.getVariable();
                const key = name.replace(/_(file|texture)$/, '');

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
        }

        return out;
    }
}
