import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { Asset } from '../../models/asset.model';

@Component({
  selector: 'app-file-card',
  templateUrl: './file-card.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FileCardComponent {
  @Input() asset!: Asset;
}
