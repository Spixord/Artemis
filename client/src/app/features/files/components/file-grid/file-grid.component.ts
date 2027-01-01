import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { AsyncPipe, DatePipe } from '@angular/common';
import { BehaviorSubject, Observable, switchMap } from 'rxjs';
import { Router } from '@angular/router';

import { DashboardService } from '../../services/dashboard.service';
import { Asset } from '../../models/asset.model';
import { ArtemisTextComponent } from '@shared/components/text';
import { ArtemisCheckboxComponent } from '@shared/components/checkbox/checkbox.component';
import { NgIcon } from '@ng-icons/core';

@Component({
    selector: 'artemis-file-grid',
    standalone: true,
    templateUrl: './file-grid.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AsyncPipe, DatePipe, ArtemisTextComponent, ArtemisCheckboxComponent, NgIcon],
})
export class FileGridComponent implements OnInit {
    assets$!: Observable<Asset[]>;
    renamingId: string | null = null;
    selectedIds = new Set<string>();

    private refresh$ = new BehaviorSubject<void>(undefined);

    private readonly dashboardService = inject(DashboardService);
    private readonly router = inject(Router);

    ngOnInit(): void {
        this.assets$ = this.refresh$.pipe(switchMap(() => this.dashboardService.listAssets()));
    }

    openAsset(id: string): void {
        if (this.renamingId) {
            return;
        }
        this.router.navigate(['/scene', id]);
    }

    isSelected(id: string): boolean {
        return this.selectedIds.has(id);
    }

    toggleSelect(id: string, checked: boolean): void {
        const next = new Set(this.selectedIds);

        if (checked) {
            next.add(id);
        } else {
            next.delete(id);
        }

        this.selectedIds = next;
    }

    getSingleSelectedAsset(assets: Asset[]): Asset | undefined {
        if (this.selectedIds.size !== 1) {
            return undefined;
        }
        const id = [...this.selectedIds][0];
        return assets.find((a) => a.id === id);
    }

    getSelectionState(assets: Asset[]): {
        allSelected: boolean;
        indeterminate: boolean;
    } {
        const selectedCount = assets.reduce((count, asset) => count + Number(this.selectedIds.has(asset.id)), 0);

        return {
            allSelected: assets.length > 0 && selectedCount === assets.length,
            indeterminate: selectedCount > 0 && selectedCount < assets.length,
        };
    }

    toggleSelectAll(assets: Asset[], checked: boolean): void {
        const next = new Set(this.selectedIds);

        for (const asset of assets) {
            if (checked) {
                next.add(asset.id);
            } else {
                next.delete(asset.id);
            }
        }

        this.selectedIds = next;
    }

    clearSelection(): void {
        this.selectedIds = new Set<string>();
    }

    startRename(asset: Asset): void {
        this.renamingId = asset.id;
    }

    cancelRename(): void {
        this.renamingId = null;
    }

    confirmRename(asset: Asset, newName: string): void {
        const trimmed = newName.trim();
        this.renamingId = null;

        if (!trimmed || trimmed === asset.name) {
            return;
        }

        this.dashboardService.renameAsset(asset.id, trimmed).subscribe({
            next: () => this.refresh$.next(),
            error: () => alert('Failed to rename. Try again.'),
        });
    }

    deleteSelected(): void {
        const ids = Array.from(this.selectedIds);
        if (!ids.length) {
            return;
        }

        const label = ids.length === 1 ? 'this item' : `these ${ids.length} items`;
        if (!confirm(`Delete ${label}? This cannot be undone.`)) {
            return;
        }

        this.dashboardService.bulkDeleteAssets(ids).subscribe({
            next: () => {
                this.clearSelection();
                this.refresh$.next();
            },
            error: () => alert('Failed to delete. Try again.'),
        });
    }
}
