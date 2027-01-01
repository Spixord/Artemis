import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NodeDrillDownService } from '@core/domains/node-graph/services/node-drilldown.service';
import { ArtemisButtonComponent } from '@shared/components/button';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-node-graph-breadcrumb',
    standalone: true,
    imports: [CommonModule, ArtemisButtonComponent],
    templateUrl: './node-graph-breadcrumb.component.html',
})
export class NodeGraphBreadcrumbComponent {
    private readonly nodeDrillDownService = inject(NodeDrillDownService);

    readonly crumbs = computed(() => ['Geometry', ...this.nodeDrillDownService.stack().map((entry) => entry.label)]);

    /** -1 for the root "Geometry" crumb, otherwise the index into NodeDrillDownService's stack. */
    readonly crumbClick = output<number>();

    onCrumbClick(displayIndex: number): void {
        this.crumbClick.emit(displayIndex - 1);
    }
}
