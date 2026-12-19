import { Directive, inject, input, Renderer2 } from '@angular/core';
import { LayoutService } from '@services/core/layout.service';

@Directive({
    selector: '[artemisLayoutResizer]',
    standalone: true,
    host: {
        '(mousedown)': 'onMouseDown($event)',
        '[style.cursor]': '"col-resize"',
        '[style.user-select]': '"none"',
    },
})
export class ResizerDirective {
    readonly side = input.required<'main-left' | 'main-right'>();

    private layoutService = inject(LayoutService);
    private renderer = inject(Renderer2);

    onMouseDown(event: MouseEvent): void {
        const side = this.side();

        const startX = event.clientX;
        const startWidth =
            side === 'main-left' ? this.layoutService.leftContainerWidth() : this.layoutService.rightContainerWidth();

        const onMouseMove = (e: MouseEvent): void => {
            const delta = side === 'main-left' ? e.clientX - startX : startX - e.clientX;
            this.layoutService.updateWidth(this.side(), startWidth + delta);
        };

        const onMouseUp = (): void => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            this.renderer.removeClass(document.body, 'resizing');
        };

        this.renderer.addClass(document.body, 'resizing');
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    }
}
