import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { StoredFile } from '../../models/stored-file.model';
import { formatBytes } from '../../utils/format-bytes';
import { ArtemisCheckboxComponent } from '@shared/components/checkbox/checkbox.component';
import { DatePipe } from '@angular/common';

export type FileCardStatus = 'ready' | 'uploading' | 'failed';

@Component({
    selector: 'artemis-file-card',
    standalone: true,
    templateUrl: './file-card.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ArtemisCheckboxComponent, DatePipe],
})
export class FileCardComponent {
    readonly file = input.required<StoredFile>();
    readonly selected = input(false);
    readonly selectable = input(false);
    readonly status = input<FileCardStatus>('ready');
    /** Tooltip for the status overlay, e.g. the upload error. */
    readonly statusDetail = input<string | null>(null);

    /** Primary click or Enter/Space; the parent decides what it means. */
    readonly activate = output<StoredFile>();
    readonly selectedChange = output<boolean>();

    readonly sizeLabel = computed(() => formatBytes(this.file().sizeBytes));
}
