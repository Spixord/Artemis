import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InfiniteDragDirective } from '@directives/infinite-drag.directive';
import { InfiniteDragMove } from '@directives/infinite-drag.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-draggable-number-input',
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
    @Input() softmin?: number;
    @Input() softmax?: number;
    @Input() value = 0;
    @Input() step = 0.001;
    @Input() inputType: 'float' | 'integer' = 'float';
    @Input() min = 0;
    @Input() max = 100;
    @Output() valueChange = new EventEmitter<number>();

    @ViewChild('dragElement') dragElement!: ElementRef<HTMLElement>;
    @ViewChild('inputElement') inputElement!: ElementRef<HTMLInputElement>;

    isEditing = false;
    isDragging = false;

    private dragDistance = 0;
    private dragStartValue = 0;
    private sensitivity = 0.1;

    onDragStart(): void {
        this.isDragging = true;
        this.dragDistance = 0;
        this.dragStartValue = this.value;
    }

    onDragMove(event: InfiniteDragMove): void {
        if (!this.isDragging) {
            return;
        }

        this.dragDistance += event.deltaX;

        const multiplier = event.shiftKey ? 0.01 : event.ctrlKey ? 1 : this.sensitivity;

        let deltaValue: number;

        if (this.inputType === 'integer') {
            deltaValue = Math.round(this.dragDistance * multiplier * 0.5);
        } else {
            deltaValue = this.dragDistance * multiplier * this.step;
        }

        let newValue = this.dragStartValue + deltaValue;

        newValue = Math.max(this.min, Math.min(this.max, newValue));

        if (this.inputType === 'integer') {
            newValue = Math.round(newValue);
        }

        this.value = newValue;
        this.valueChange.emit(this.value);
    }

    onDragEnd(): void {
        this.isDragging = false;
    }

    get displayValue(): string {
        return this.inputType === 'integer' ? Math.round(this.value).toString() : this.value.toFixed(3);
    }

    get title(): string {
        if (this.softmin !== null && this.softmax !== null) {
            return `softmin(${this.softmin}) - softmax(${this.softmax})`;
        }
        if (this.softmin !== null) {
            return `softmin(${this.softmin})`;
        }
        if (this.softmax !== null) {
            return `softmax(${this.softmax})`;
        }
        return '';
    }

    get fillPercentage(): number {
        const clampedValue = Math.max(this.min, Math.min(this.max, this.value));
        return ((clampedValue - this.min) / (this.max - this.min)) * 100;
    }

    startEditing(): void {
        this.isEditing = true;
        setTimeout(() => {
            if (this.inputElement) {
                this.inputElement.nativeElement.focus();
                this.inputElement.nativeElement.select();
            }
        });
    }

    stopEditing(): void {
        if (this.inputElement) {
            let newValue = parseFloat(this.inputElement.nativeElement.value);
            if (!isNaN(newValue)) {
                // Clamp value between min and max
                newValue = Math.max(this.min, Math.min(this.max, newValue));

                if (this.inputType === 'integer') {
                    newValue = Math.round(newValue);
                }
                this.value = newValue;
                this.valueChange.emit(this.value);
            }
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
