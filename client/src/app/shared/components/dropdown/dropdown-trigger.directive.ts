import { Directive, ElementRef, inject } from '@angular/core';

@Directive({
    selector: '[artemisDropdownTrigger]',
    standalone: true,
})
export class ArtemisDropdownTriggerDirective {
    readonly elementRef = inject(ElementRef<HTMLElement>);

    get element(): HTMLElement {
        return this.elementRef.nativeElement;
    }

    focus(): void {
        const button = this.element.matches('button')
            ? this.element
            : this.element.querySelector<HTMLElement>('button:not(:disabled)');

        button?.focus();
    }
}
