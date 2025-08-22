// mesh-standard-material-properties.component.ts
import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MaterialProperty } from '@interfaces/material';
import { BaseMaterialPropertiesComponent } from '@components/material-properties/base-material-properties/base-material-properties.component';

@Component({
  selector: 'app-mesh-standard-material-properties',
  standalone: true,
  imports: [CommonModule, BaseMaterialPropertiesComponent],
  template: `
    <div class="space-y-4">
      <!-- Standard Material Properties -->
      <div>
        <h4 class="text-xs font-medium text-purple-300 mb-3">
          Standard Properties
        </h4>
        <app-base-material-properties
          [properties]="standardProperties"
          (colorChange)="onColorChange($event)"
          (numberChange)="onNumberChange($event)"
          (booleanChange)="onBooleanChange($event)"
        >
        </app-base-material-properties>
      </div>

      <!-- Advanced Properties Section -->
      <div class="border-t border-purple-800 pt-4">
        <button
          (click)="showAdvanced = !showAdvanced"
          class="flex items-center justify-between w-full text-xs text-white hover:text-purple-300 transition-colors"
        >
          <span>Advanced Properties</span>
          <svg
            class="w-4 h-4 transform transition-transform duration-200"
            [class.rotate-180]="showAdvanced"
            stroke="currentColor"
            viewBox="0 0 24 24"
            fill="none"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M19 9l-7 7-7-7"
            ></path>
          </svg>
        </button>

        @if (showAdvanced) {
          <div class="mt-3">
            <app-base-material-properties
              [properties]="advancedProperties"
              (colorChange)="onColorChange($event)"
              (numberChange)="onNumberChange($event)"
              (booleanChange)="onBooleanChange($event)"
            >
            </app-base-material-properties>
          </div>
        }
      </div>
    </div>
  `,
})
export class MeshStandardMaterialPropertiesComponent {
  @Input() standardProperties: MaterialProperty[] = [];
  @Input() advancedProperties: MaterialProperty[] = [];
  @Input() showAdvanced: boolean = false;

  @Output() colorChange = new EventEmitter<{ key: string; value: string }>();
  @Output() numberChange = new EventEmitter<{ key: string; value: number }>();
  @Output() booleanChange = new EventEmitter<{ key: string; value: boolean }>();
  @Output() advancedToggle = new EventEmitter<boolean>();

  onColorChange(event: { key: string; value: string }): void {
    this.colorChange.emit(event);
  }

  onNumberChange(event: { key: string; value: number }): void {
    this.numberChange.emit(event);
  }

  onBooleanChange(event: { key: string; value: boolean }): void {
    this.booleanChange.emit(event);
  }

  toggleAdvanced(): void {
    this.showAdvanced = !this.showAdvanced;
    this.advancedToggle.emit(this.showAdvanced);
  }
}
