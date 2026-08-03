import {inject, Injectable } from '@angular/core';
import { from, map, Observable, of } from 'rxjs';
import { Asset } from '../models/asset.model';
import { SceneApiService } from '@services/scene/scene-api.service';

@Injectable({ providedIn: 'root' })
export class DashboardService {
    private readonly sceneApiService = inject(SceneApiService);

    listAssets(): Observable<Asset[]> {
        return this.sceneApiService.getAllScenes().pipe(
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

    renameAsset(id: string, name: string): Observable<void> {
        return from(this.sceneApiService.renameScene(id, name)).pipe(map(() => undefined));
    }

    deleteAsset(id: string): Observable<void> {
        return from(this.sceneApiService.deleteScene(id)).pipe(map(() => undefined));
    }

    bulkDeleteAssets(ids: string[]): Observable<void> {
        return from(this.sceneApiService.bulkDeleteScenes(ids)).pipe(map(() => undefined));
    }

    getStorageInfo(): Observable<{ used: number; total: number }> {
        const dummyStorage = {
            used: 8_400_000, // bytes used
            total: 50_000_000, // bytes total
        };
        return of(dummyStorage);
    }
}
