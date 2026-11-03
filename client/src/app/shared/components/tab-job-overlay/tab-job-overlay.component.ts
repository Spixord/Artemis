import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { JobManagerService } from '@jobs/job-manager.service';
import type { JobRecord } from '@jobs/job.types';

/**
 * Place this inside the active tab's position:relative content host.
 * It overlays only that tab's content; workspace navigation remains outside it.
 */
@Component({
    selector: 'artemis-tab-job-overlay',
    standalone: true,
    imports: [DecimalPipe],
    templateUrl: './tab-job-overlay.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabJobOverlayComponent {
    private readonly jobManagerService = inject(JobManagerService);

    readonly tabId = input.required<string>();

    readonly state = computed(() => this.jobManagerService.getTabState(this.tabId()));
    readonly primaryJob = computed<JobRecord | null>(() => {
        const jobs = this.state().blockingJobs;
        return jobs.find((job) => job.status === 'RUNNING' || job.status === 'FINALIZING') ?? jobs[0] ?? null;
    });

    cancel(jobId: string): void {
        this.jobManagerService.cancel(jobId);
    }
}
