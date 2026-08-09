import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-draggable-number-input',
    standalone: true,
    imports: [CommonModule, FormsModule],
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
    private startX = 0;
    private startValue = 0;
    private sensitivity = 0.1;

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

    onMouseDown(event: MouseEvent): void {
        if (this.isEditing) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        this.isDragging = true;
        this.startX = event.clientX;
        this.startValue = this.value;

        document.addEventListener('mousemove', this.onMouseMove);
        document.addEventListener('mouseup', this.onMouseUp);
        document.body.style.cursor = 'ew-resize';
    }

    private onMouseMove = (event: MouseEvent): void => {
        if (!this.isDragging) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        const deltaX = event.clientX - this.startX;
        const multiplier = event.shiftKey ? 0.01 : event.ctrlKey ? 1 : this.sensitivity;

        let deltaValue: number;
        if (this.inputType === 'integer') {
            // For integers, move by whole numbers based on pixel movement
            deltaValue = Math.round(deltaX * multiplier * 0.5); // Adjust sensitivity for integers
        } else {
            // For floats, use standard step-based movement
            deltaValue = deltaX * multiplier * this.step;
        }

        let newValue = this.startValue + deltaValue;

        // Clamp value between min and max
        newValue = Math.max(this.min, Math.min(this.max, newValue));

        if (this.inputType === 'integer') {
            newValue = Math.round(newValue);
        }

        this.value = newValue;
        this.valueChange.emit(this.value);
    };

    private onMouseUp = (event: MouseEvent): void => {
        event.preventDefault();
        event.stopPropagation();

        this.isDragging = false;
        document.removeEventListener('mousemove', this.onMouseMove);
        document.removeEventListener('mouseup', this.onMouseUp);
        document.body.style.cursor = 'default';
    };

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
