import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { ArtemisButtonComponent } from '@shared/components/button';
import { AssetLibraryService } from '../../services/asset-library.service';
import { ASSET_ACCEPT, StoredFile } from '../../models/stored-file.model';
import { FileCardComponent } from '../file-card/file-card.component';

@Component({
    selector: 'artemis-asset-manager',
    host: { class: 'block h-full w-full min-w-0' },
    standalone: true,
    templateUrl: './asset-manager.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [AssetLibraryService],
    imports: [FileCardComponent, ArtemisButtonComponent],
})
export class AssetManagerComponent implements OnInit {
    readonly assetLibraryService = inject(AssetLibraryService);

    /** When set, the selection can be confirmed with this action label. */
    readonly pickLabel = input<string | null>(null);
    readonly picked = output<StoredFile[]>();

    readonly accept = ASSET_ACCEPT;

    readonly selectedIds = signal<ReadonlySet<string>>(new Set());
    readonly selectedFiles = computed(() =>
        this.assetLibraryService.files().filter((file) => this.selectedIds().has(file.id)),
    );

    ngOnInit(): void {
        void this.assetLibraryService.refresh();
    }

    toggle(file: StoredFile): void {
        this.setSelected(file.id, !this.selectedIds().has(file.id));
    }

    setSelected(id: string, selected: boolean): void {
        const next = new Set(this.selectedIds());

        if (selected) {
            next.add(id);
        } else {
            next.delete(id);
        }

        this.selectedIds.set(next);
    }

    clearSelection(): void {
        this.selectedIds.set(new Set());
    }

    confirmPick(): void {
        this.picked.emit(this.selectedFiles());
    }

    onFilesChosen(event: Event): void {
        const input = event.target as HTMLInputElement;
        const files = Array.from(input.files ?? []);

        input.value = '';

        void this.assetLibraryService.upload(files);
    }
}
