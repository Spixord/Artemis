import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { AssetLibraryService } from '@features/files/services/asset-library.service';
import { FileCardComponent } from '@features/files/components/file-card/file-card.component';
import { ArtemisTextComponent } from '@shared/components/text';

const RECENT_LIMIT = 8;

@Component({
    selector: 'artemis-recent-files',
    standalone: true,
    templateUrl: './recent-activity.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [AssetLibraryService],
    imports: [FileCardComponent, ArtemisTextComponent],
})
export class RecentActivityComponent implements OnInit {
    readonly library = inject(AssetLibraryService);

    ngOnInit(): void {
        void this.library.refresh(RECENT_LIMIT);
    }
}
