import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { JobManagerService } from '@jobs/job-manager.service';
import type { JobRecord, JobStatus } from '@jobs/job.types';
import { ContextMenuService } from '@services/core/context-menu.service';
import type { ContextMenuItem } from '@core/components/context-menu/context-menu.component';

const STATUS_LABEL: Partial<Record<JobStatus, string>> = {
    QUEUED: 'Queued',
    RUNNING: 'In progress',
    FINALIZING: 'Finalizing',
};

@Component({
    selector: 'artemis-tab-job-overlay',
    standalone: true,
    templateUrl: './tab-job-overlay.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'relative z-30 block h-0 shrink-0' },
})
export class TabJobOverlayComponent {
    private readonly jobManagerService = inject(JobManagerService);
    private readonly contextMenuService = inject(ContextMenuService);

    readonly tabId = input.required<string>();

    readonly state = computed(() => this.jobManagerService.getTabState(this.tabId()));
    readonly activeJobs = computed(() => [...this.state().blockingJobs, ...this.state().backgroundJobs]);
    readonly primaryJob = computed<JobRecord | null>(() => {
        const jobs = this.activeJobs();
        return jobs.find((job) => job.status === 'RUNNING' || job.status === 'FINALIZING') ?? jobs[0] ?? null;
    });

    barColor(job: JobRecord): string {
        switch (job.status) {
            case 'QUEUED':
                return 'bg-ui-action-secondary';
            case 'FINALIZING':
                return 'bg-artemis-primary-2';
            default:
                return 'bg-ui-action-primary';
        }
    }

    openDetails(event: MouseEvent, job: JobRecord): void {
        const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const items = this.detailItems(job);

        const others = this.activeJobs().filter((other) => other.id !== job.id);
        if (others.length > 0) {
            items.push(
                { label: '', separator: true },
                ...others.map((other): ContextMenuItem => ({ label: other.label, submenu: this.detailItems(other) })),
            );
        }

        this.contextMenuService.openContextMenu({ x: event.clientX, y: rect.bottom + 4 }, items, job.label);
    }

    private detailItems(job: JobRecord): ContextMenuItem[] {
        const items: ContextMenuItem[] = [
            { label: `Status: ${STATUS_LABEL[job.status] ?? job.status}`, disabled: true },
        ];

        const message = job.progress?.message ?? job.description;
        if (message) {
            items.push({ label: message, disabled: true });
        }

        if (job.progress?.percentage !== undefined) {
            items.push({ label: `Progress: ${Math.round(job.progress.percentage)}%`, disabled: true });
        }

        if (job.cancellable) {
            items.push({ label: '', separator: true });
            items.push({ label: 'Cancel operation', action: () => this.jobManagerService.cancel(job.id) });
        }

        return items;
    }
}
