export interface Asset {
  id: string;
  name: string;
  type: 'model' | 'hdri' | 'texture' | 'folder' | 'archive' | 'image';
  previewUrl?: string;
  sizeBytes?: number;
  createdAt?: string;
  isFolder?: boolean;
  folderName?: string;
}
