import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { DashboardService } from '../../services/dashboard.service';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { AsyncPipe } from '@angular/common';

@Component({
  selector: 'app-storage-progress',
  templateUrl: './storage-progress.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AsyncPipe],
})
export class StorageProgressComponent implements OnInit {
  pct$!: Observable<number>;
  usedText$!: Observable<string>;

  constructor(private svc: DashboardService) {}

  ngOnInit() {
    const info$ = this.svc.getStorageInfo();
    this.pct$ = info$.pipe(map((i) => Math.round((i.used / i.total) * 100)));
    this.usedText$ = info$.pipe(
      map(
        (i) =>
          `${(i.used / 1024 / 1024 / 1024).toFixed(2)}GB of ${(i.total / 1024 / 1024 / 1024).toFixed(0)}GB used`,
      ),
    );
  }
}
