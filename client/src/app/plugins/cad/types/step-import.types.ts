export interface StepPartMeta {
    id: number;
    parent_id: number;
    name: string;
    is_assembly: boolean;
    is_component: boolean;
    has_geometry: boolean;
    visible: boolean;
    transform: number[];
    world_transform: number[];
}

export interface StepImportMeta {
    asset_id: number;
    file_name: string;
    format: string;
    unit: string;
    root_count: number;
    part_count: number;
    vertex_count: number;
    face_count: number;
    bounding_box: [
        [number, number, number],
        [number, number, number],
    ];
    parts: StepPartMeta[];
}

export interface PreviewResponse {
    source_id: string;
    asset_id: number;
    meta: StepImportMeta;
}
