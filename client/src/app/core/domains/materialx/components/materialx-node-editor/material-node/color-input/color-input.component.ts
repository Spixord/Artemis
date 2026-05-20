import {
  Component,
  EventEmitter,
  forwardRef,
  Input,
  OnChanges,
  OnInit,
  Output,
} from '@angular/core';
import {
  ControlValueAccessor,
  FormsModule,
  NG_VALUE_ACCESSOR,
} from '@angular/forms';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-color-input',
  standalone: true,
  imports: [CommonModule, FormsModule],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => ColorInputComponent),
      multi: true,
    },
  ],
  templateUrl: 'color-input.component.html',
})
export class ColorInputComponent
  implements ControlValueAccessor, OnInit, OnChanges
{
  @Input() hasAlpha: boolean = false;
  @Input() value: number[] = [];
  @Output() valueChange = new EventEmitter<number[]>();

  values: number[] = [];
  expanded: boolean = false;
  private onChange = (value: number[]) => {};
  onTouched = () => {};

  ngOnInit(): void {
    this.initializeValues();
  }

  ngOnChanges(): void {
    this.initializeValues();
  }

  private initializeValues(): void {
    if (Array.isArray(this.value)) {
      this.values = [...this.value];
    } else {
      this.values = this.hasAlpha ? [1, 1, 1, 1] : [1, 1, 1];
    }

    const expectedLength = this.hasAlpha ? 4 : 3;
    while (this.values.length < expectedLength) {
      this.values.push(this.hasAlpha && this.values.length === 3 ? 1 : 0);
    }
    this.values = this.values.slice(0, expectedLength);
  }

  onColorPickerChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    const hex = target.value;

    // Convert hex to RGB
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;

    this.values[0] = r;
    this.values[1] = g;
    this.values[2] = b;
    // Keep existing alpha if present

    const newValues = [...this.values];
    this.onChange(newValues);
    this.valueChange.emit(newValues);
  }

  getHexColor(): string {
    const [r, g, b] = this.values;
    const rHex = Math.round((r || 0) * 255)
      .toString(16)
      .padStart(2, '0');
    const gHex = Math.round((g || 0) * 255)
      .toString(16)
      .padStart(2, '0');
    const bHex = Math.round((b || 0) * 255)
      .toString(16)
      .padStart(2, '0');

    return `#${rHex}${gHex}${bHex}`;
  }

  // ControlValueAccessor implementation
  writeValue(value: number[]): void {
    this.value = value || [];
    this.initializeValues();
  }

  registerOnChange(fn: (value: number[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
}
