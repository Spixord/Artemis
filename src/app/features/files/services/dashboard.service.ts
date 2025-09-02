import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import { Asset } from '../models/asset.model';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  constructor() {}

  listAssets(): Observable<Asset[]> {
    const dummyAssets: Asset[] = [
      {
        id: '1',
        name: 'Spaceship Model',
        type: 'model',
        previewUrl: '/assets/previews/spaceship.png',
        sizeBytes: 2_400_000,
        createdAt: '2025-08-01T10:00:00Z',
      },
      {
        id: '2',
        name: 'Desert Texture',
        type: 'texture',
        previewUrl: '/assets/previews/desert.jpg',
        sizeBytes: 800_000,
        createdAt: '2025-08-15T14:30:00Z',
      },
      {
        id: '3',
        name: 'City HDRI',
        type: 'hdri',
        previewUrl: '/assets/previews/city.hdr',
        sizeBytes: 5_200_000,
        createdAt: '2025-08-25T09:15:00Z',
      },
    ];
    return of(dummyAssets);
  }

  getStorageInfo(): Observable<{ used: number; total: number }> {
    const dummyStorage = {
      used: 8_400_000, // bytes used
      total: 50_000_000, // bytes total
    };
    return of(dummyStorage);
  }
}
