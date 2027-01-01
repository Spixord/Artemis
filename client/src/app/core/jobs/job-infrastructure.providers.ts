import { type EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { JOB_SCHEDULER_CONFIG, type JobSchedulerConfig } from './job-scheduler.service';

/** Optional app-level configuration. The default is two total active jobs. */
export function provideArtemisJobInfrastructure(config: Partial<JobSchedulerConfig> = {}): EnvironmentProviders {
    return makeEnvironmentProviders([
        {
            provide: JOB_SCHEDULER_CONFIG,
            useValue: {
                maxConcurrentJobs: config.maxConcurrentJobs ?? 3,
            } satisfies JobSchedulerConfig,
        },
    ]);
}
