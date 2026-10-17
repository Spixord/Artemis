import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InfiniteDragDirective } from '@directives/infinite-drag.directive';
import { InfiniteDragMove } from '@directives/infinite-drag.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-draggable-number-input',
    standalone: true,
    imports: [CommonModule, FormsModule, InfiniteDragDirective],
    templateUrl: './draggable-number-input.component.html',
    styles: [
        `
            :host {
                display: block;
            }

            input[type='number']::-webkit-outer-spin-button,
            input[type='number']::-webkit-inner-spin-button {
                -webkit-appearance: none;
                margin: 0;
            }

            input[type='number'] {
                -moz-appearance: textfield;
            }
        `,
    ],
})
export class DraggableNumberInputComponent {
    readonly softmin = input<number>();
    readonly softmax = input<number>();
    readonly value = input(0);
    readonly step = input(0.001);
    readonly inputType = input<'float' | 'integer'>('float');
    readonly min = input(0);
    readonly max = input(100);

    readonly valueChange = output<number>();

    readonly dragElement = viewChild.required<ElementRef<HTMLElement>>('dragElement');
    readonly inputElement = viewChild.required<ElementRef<HTMLInputElement>>('inputElement');

    isEditing = false;
    isDragging = false;

    private dragValue = 0;
    private sensitivity = 0.1;

    onDragStart(): void {
        this.isDragging = true;
        this.dragValue = this.value();
    }

    onDragMove(event: InfiniteDragMove): void {
        if (!this.isDragging) {
            return;
        }

        const multiplier = event.shiftKey ? 0.01 : event.ctrlKey ? 1 : this.sensitivity;

        const deltaValue = event.deltaX * multiplier * (this.inputType() === 'integer' ? 0.5 : this.step());

        const min = this.min();
        const max = this.max();

        this.dragValue = Math.max(min, Math.min(max, this.dragValue + deltaValue));

        const newValue = this.inputType() === 'integer' ? Math.round(this.dragValue) : this.dragValue;

        this.valueChange.emit(newValue);
    }

    onDragEnd(): void {
        this.isDragging = false;
    }

    get displayValue(): string {
        return this.inputType() === 'integer' ? Math.round(this.value()).toString() : this.value().toFixed(3);
    }

    get title(): string {
        const softmin = this.softmin();
        const softmax = this.softmax();

        if (softmin !== null && softmax !== null) {
            return `softmin(${softmin}) - softmax(${softmax})`;
        }

        if (softmin !== null) {
            return `softmin(${softmin})`;
        }

        if (softmax !== null) {
            return `softmax(${softmax})`;
        }

        return '';
    }

    get fillPercentage(): number {
        const min = this.min();
        const max = this.max();
        const value = this.value();

        if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(value) || max <= min) {
            return 0;
        }

        const clampedValue = Math.max(min, Math.min(max, value));

        return ((clampedValue - min) / (max - min)) * 100;
    }

    startEditing(): void {
        this.isEditing = true;

        setTimeout(() => {
            const element = this.inputElement().nativeElement;
            element.focus();
            element.select();
        });
    }

    stopEditing(): void {
        const inputElement = this.inputElement().nativeElement;
        const parsedValue = Number(inputElement.value);

        if (inputElement.value.trim() !== '' && Number.isFinite(parsedValue)) {
            let newValue = Math.max(this.min(), Math.min(this.max(), parsedValue));

            if (this.inputType() === 'integer') {
                newValue = Math.round(newValue);
            }

            this.valueChange.emit(newValue);
        }

        this.isEditing = false;
    }

    onKeyDown(event: KeyboardEvent): void {
        event.stopPropagation();
        if (event.key === 'Enter' || event.key === 'Escape') {
            this.stopEditing();
        }
    }
}
