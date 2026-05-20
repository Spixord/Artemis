import { Injectable } from '@angular/core';
import { map, Observable, of } from 'rxjs';
import { Asset } from '../models/asset.model';
import { SceneApiService } from '@services/scene/scene-api.service';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  constructor(private sceneApi: SceneApiService) {}

  listAssets(): Observable<Asset[]> {
    return this.sceneApi.getAllScenes().pipe(
      map((scenes) =>
        scenes.map((s) => {
          const asset: Asset = {
            id: s.scene_id,
            name: s.name ?? 'Untitled Scene',
            type: 'scene',
            previewUrl: undefined,
            sizeBytes: 0,
            createdAt: s.created_at ?? new Date().toISOString(),
            isFolder: false,
            modifiedAt: s.updated_at ?? s.created_at,
            isPublic: false,
            sharedWith: [],
          };
          return asset;
        }),
      ),
    );
  }

  getStorageInfo(): Observable<{ used: number; total: number }> {
    const dummyStorage = {
      used: 8_400_000, // bytes used
      total: 50_000_000, // bytes total
    };
    return of(dummyStorage);
  }
}
