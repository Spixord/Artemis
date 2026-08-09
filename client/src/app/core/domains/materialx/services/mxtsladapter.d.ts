export type CreateMxWgslMaterialOptions = {
    THREE: any;
    TSL: any;
    wgsl: string;
    manifest: any;
    textures?: Record<string, any>;
    uvNode?: any;
    light?: { direction?: any; color?: any } | null;
    lightData?: any;
    numLights?: number | null;
    environment?: {
        radiance?: any;
        irradiance?: any;
        matrix?: any;
        mips?: number;
        samples?: number;
        intensity?: number;
    } | null;
    useGeometryTangent?: boolean;
};

export function createMxWgslMaterial(options: CreateMxWgslMaterialOptions): any;
