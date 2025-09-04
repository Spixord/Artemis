export interface Asset {
  id: string;
  name: string;
  type:
    | 'scene'
    | 'project'
    | 'model'
    | 'hdri'
    | 'texture'
    | 'folder'
    | 'archive'
    | 'image';
  previewUrl?: string;
  sizeBytes?: number;
  createdAt?: string;
  isFolder?: boolean;
  folderName?: string;
}
