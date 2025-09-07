import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { DashboardService } from '../../services/dashboard.service';
import { Observable } from 'rxjs';
import { Asset } from '../../models/asset.model';
import { FileCardComponent } from '@features/files/components/file-card/file-card.component';
import { AsyncPipe, DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-file-grid',
  templateUrl: './file-grid.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FileCardComponent, AsyncPipe, DatePipe, DecimalPipe, RouterLink],
})
export class FileGridComponent implements OnInit {
  assets$!: Observable<Asset[]>;

  constructor(private svc: DashboardService) {}

  ngOnInit() {
    this.assets$ = this.svc.listAssets();
  }
}
