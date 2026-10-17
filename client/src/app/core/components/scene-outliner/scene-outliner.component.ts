import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';

import { NgClass } from '@angular/common';

import { CdkDrag, CdkDragDrop, CdkDragPreview, CdkDropList } from '@angular/cdk/drag-drop';

import { CdkVirtualForOf, CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';

import { NgIcon, provideIcons } from '@ng-icons/core';

import {
    lucideBox,
    lucideChevronDown,
    lucideChevronRight,
    lucideEye,
    lucideEyeOff,
    lucideFolder,
    lucidePaintBucket,
    lucideShapes,
} from '@ng-icons/lucide';

import { SceneOutlinerNode } from '@core/domains/node-graph/types/node-graph.types';

import { SceneOutlinerService } from '@services/scene/scene-outliner.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,

    selector: 'artemis-scene-outliner',

    templateUrl: './scene-outliner.component.html',

    standalone: true,

    imports: [
        NgClass,
        NgIcon,
        ScrollingModule,
        CdkVirtualScrollViewport,
        CdkVirtualForOf,
        CdkDrag,
        CdkDragPreview,
        CdkDropList,
    ],

    providers: [
        provideIcons({
            lucideBox,
            lucideChevronDown,
            lucideChevronRight,
            lucideEye,
            lucideEyeOff,
            lucideFolder,
            lucideShapes,
            lucidePaintBucket,
        }),
    ],
})
export class SceneOutlinerComponent implements OnInit {
    readonly outliner = inject(SceneOutlinerService);

    /* Fixed row height is required for virtual scrolling. */
    readonly rowHeight = 28;
    readonly minBufferPx = this.rowHeight * 8;
    readonly maxBufferPx = this.rowHeight * 20;

    ngOnInit(): void {
        void this.outliner.refresh(true);
    }

    onNodeSelect(node: SceneOutlinerNode, event: MouseEvent): void {
        event.stopPropagation();

        this.outliner.select(node, event.shiftKey || event.ctrlKey || event.metaKey);
    }

    toggleExpand(node: SceneOutlinerNode, event: MouseEvent): void {
        event.stopPropagation();

        this.outliner.toggleExpanded(node);
    }

    async toggleVisibility(node: SceneOutlinerNode, event: MouseEvent): Promise<void> {
        event.stopPropagation();

        await this.outliner.toggleVisibility(node);
    }

    async onDrop(event: CdkDragDrop<unknown>): Promise<void> {
        if (!event.isPointerOverContainer) {
            return;
        }

        // Resolve the row under the pointer; currentIndex is meaningless with sorting off + virtual scroll.
        const key = document.elementFromPoint(event.dropPoint.x, event.dropPoint.y)?.closest<HTMLElement>('[data-key]')
            ?.dataset['key'];

        const target = key ? this.outliner.getNode(key) : undefined;

        // No row under the pointer means "move to root".
        await this.outliner.reparent(event.item.data as SceneOutlinerNode, target ?? null);
    }

    readonly trackNode = (_index: number, node: SceneOutlinerNode): string => node.key;
}
