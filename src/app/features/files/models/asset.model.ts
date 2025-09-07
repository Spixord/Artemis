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
  previewUrl?: string | null;
  sizeBytes?: number | null;
  createdAt?: string | null;
  modifiedAt?: string | null;
  isFolder?: boolean;
  folderName?: string | null;
  isPublic?: boolean;
  sharedWith?: { name?: string; email?: string; avatarUrl?: string }[];
}
