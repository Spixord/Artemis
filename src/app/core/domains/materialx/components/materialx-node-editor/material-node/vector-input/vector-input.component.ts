import {
  Component,
  Input,
  Output,
  EventEmitter,
  forwardRef,
  OnInit,
  OnChanges,
  ElementRef,
  ViewChild,
  AfterViewInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormsModule,
  ControlValueAccessor,
  NG_VALUE_ACCESSOR,
} from '@angular/forms';

@Component({
  selector: 'app-vector-input',
  standalone: true,
  imports: [CommonModule, FormsModule],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => VectorInputComponent),
      multi: true,
    },
  ],
  template: `
    <div class="flex items-center space-x-2">
      @if (components === 3) {
        <!-- Sphere widget for vector3 -->
        <div class="flex flex-col items-center mr-2">
          <canvas
            #sphereCanvas
            width="60"
            height="60"
            class="border border-gray-500 rounded cursor-pointer"
            (mousedown)="onSphereMouseDown($event)"
            (mousemove)="onSphereMouseMove($event)"
            (mouseup)="onSphereMouseUp($event)"
            (mouseleave)="onSphereMouseUp($event)"
          ></canvas>
        </div>
      }

      @for (component of componentLabels; track $index) {
        <div class="flex flex-col items-center">
          <label class="text-[8px] mb-1">{{ component.label }}</label>
          <input
            type="number"
            step="0.01"
            [value]="values[$index] || 0"
            (input)="onComponentChange($index, $event)"
            (blur)="onTouched()"
            (mousedown)="$event.stopPropagation()"
            (click)="$event.stopPropagation()"
            class="w-12 h-6 px-1 text-[10px] ring ring-purple-500 rounded text-white focus:outline-none text-center"
          />
        </div>
      }
    </div>
  `,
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
export class VectorInputComponent
  implements ControlValueAccessor, OnInit, OnChanges, AfterViewInit
{
  @Input() components: number = 3;
  @Input() value: number[] = [];
  @Output() valueChange = new EventEmitter<number[]>();
  @ViewChild('sphereCanvas') sphereCanvas!: ElementRef<HTMLCanvasElement>;
  private isDragging = false;
  private sphereRadius = 25;
  private centerX = 30;
  private centerY = 30;

  values: number[] = [];
  private onChange = (value: number[]) => {};
  onTouched = () => {};

  get componentLabels(): Array<{ label: string; color: string }> {
    const labels = [
      { label: 'X', color: '#ef4444' }, // red
      { label: 'Y', color: '#10b981' }, // green
      { label: 'Z', color: '#3b82f6' }, // blue
      { label: 'W', color: '#f59e0b' }, // yellow
    ];

    return labels.slice(0, this.components);
  }

  ngOnInit(): void {
    this.initializeValues();
  }

  ngOnChanges(): void {
    this.initializeValues();
  }

  ngAfterViewInit(): void {
    if (this.components === 3) {
      this.drawSphere();
    }
  }

  private drawSphere(): void {
    if (!this.sphereCanvas) return;

    const canvas = this.sphereCanvas.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas
    ctx.clearRect(0, 0, 60, 60);

    // Draw sphere background
    const gradient = ctx.createRadialGradient(25, 20, 5, 30, 30, 25);
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(1, '#666666');

    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(this.centerX, this.centerY, this.sphereRadius, 0, 2 * Math.PI);
    ctx.fill();

    // Draw normal vector as a dot
    const normal = this.getNormalizedVector();
    const dotX = this.centerX + normal.x * this.sphereRadius * 0.8;
    const dotY = this.centerY - normal.y * this.sphereRadius * 0.8; // Flip Y for canvas coords

    ctx.fillStyle = '#4f46e5'; // Purple dot
    ctx.beginPath();
    ctx.arc(dotX, dotY, 3, 0, 2 * Math.PI);
    ctx.fill();
  }

  private getNormalizedVector(): { x: number; y: number; z: number } {
    const [x, y, z] = this.values;
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    return { x: x / length, y: y / length, z: z / length };
  }

  onSphereMouseDown(event: MouseEvent): void {
    event.stopPropagation();
    event.preventDefault();
    this.isDragging = true;
    this.updateVectorFromMouse(event);
  }

  onSphereMouseMove(event: MouseEvent): void {
    if (!this.isDragging) return;
    event.stopPropagation();
    this.updateVectorFromMouse(event);
  }

  onSphereMouseUp(event: MouseEvent): void {
    event.stopPropagation();
    this.isDragging = false;
  }

  private updateVectorFromMouse(event: MouseEvent): void {
    const canvas = this.sphereCanvas.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left - this.centerX;
    const y = -(event.clientY - rect.top - this.centerY); // Flip Y

    // Calculate distance from center
    const distance = Math.sqrt(x * x + y * y);

    if (distance <= this.sphereRadius) {
      // Point is inside sphere, calculate Z
      const normalizedX = x / this.sphereRadius;
      const normalizedY = y / this.sphereRadius;
      const z = Math.sqrt(
        1 - normalizedX * normalizedX - normalizedY * normalizedY,
      );

      this.values = [normalizedX, normalizedY, z];
    } else {
      // Point is outside sphere, project to surface
      const normalizedX = x / distance;
      const normalizedY = y / distance;
      this.values = [normalizedX, normalizedY, 0];
    }

    const newValues = [...this.values];
    this.onChange(newValues);
    this.valueChange.emit(newValues);
    this.drawSphere();
  }

  private initializeValues(): void {
    if (Array.isArray(this.value)) {
      this.values = [...this.value];
    } else {
      this.values = new Array(this.components).fill(0);
    }

    // Ensure we have the right number of components
    while (this.values.length < this.components) {
      this.values.push(0);
    }
    this.values = this.values.slice(0, this.components);
    setTimeout(() => this.drawSphere(), 0);
  }

  onComponentChange(index: number, event: Event): void {
    const target = event.target as HTMLInputElement;
    const newValue = parseFloat(target.value) || 0;

    this.values[index] = newValue;

    const newValues = [...this.values];
    this.onChange(newValues);
    this.valueChange.emit(newValues);
    if (this.components === 3) {
      this.drawSphere();
    }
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

  setDisabledState(isDisabled: boolean): void {
    // Handle disabled state if needed
  }
}
