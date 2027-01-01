import { Directive, inject, TemplateRef } from '@angular/core';

@Directive({
    selector: 'ng-template[artemisDropdownPanel]',
    standalone: true,
})
export class ArtemisDropdownPanelDirective {
    readonly templateRef = inject(TemplateRef<unknown>);
}
