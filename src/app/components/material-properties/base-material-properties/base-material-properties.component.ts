// base-material-properties.component.ts
import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MaterialProperty } from '@interfaces/material';
import * as THREE from 'three';

@Component({
  selector: 'app-base-material-properties',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-3">
      @for (prop of properties; track $index) {
        <div class="py-2">
          @switch (prop.type) {
            @case ('color') {
              <div class="flex items-center justify-between">
                <label class="text-xs text-white flex-1">{{
                  prop.label
                }}</label>
                <div class="flex items-center gap-2">
                  <input
                    type="color"
                    [ngModel]="getColorHex(prop.value)"
                    (ngModelChange)="onColorChange(prop.key, $event)"
                    class="w-8 h-6 rounded border-none cursor-pointer bg-transparent"
                  />
                  <span class="text-xs text-white font-mono">
                    {{ getColorHex(prop.value) }}
                  </span>
                </div>
              </div>
            }
            @case ('number') {
              <div class="space-y-1">
                <div class="flex items-center justify-between">
                  <label class="text-xs text-white">{{ prop.label }}</label>
                  <input
                    type="number"
                    [ngModel]="prop.value"
                    (ngModelChange)="onNumberChange(prop.key, $event)"
                    [min]="prop.min || 0"
                    [max]="prop.max || 1"
                    [step]="prop.step || 0.01"
                    class="w-16 text-center border border-purple-600 rounded p-1 text-xs text-white bg-transparent focus:outline-none focus:border-purple-500"
                  />
                </div>
                <input
                  type="range"
                  [ngModel]="prop.value"
                  (ngModelChange)="onNumberChange(prop.key, $event)"
                  [min]="prop.min || 0"
                  [max]="prop.max || 1"
                  [step]="prop.step || 0.01"
                  class="w-full h-1 bg-purple-600 rounded-lg appearance-none cursor-pointer slider"
                />
              </div>
            }
            @case ('boolean') {
              <div class="flex items-center justify-between">
                <label class="text-xs text-white">{{ prop.label }}</label>
                <label class="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    [ngModel]="prop.value"
                    (ngModelChange)="onBooleanChange(prop.key, $event)"
                    class="sr-only peer"
                  />
                  <div
                    class="w-9 h-5 bg-slate-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-500"
                  ></div>
                </label>
              </div>
            }
          }
        </div>
      }
    </div>
  `,
})
export class BaseMaterialPropertiesComponent {
  @Input() properties: MaterialProperty[] = [];

  @Output() colorChange = new EventEmitter<{ key: string; value: string }>();
  @Output() numberChange = new EventEmitter<{ key: string; value: number }>();
  @Output() booleanChange = new EventEmitter<{ key: string; value: boolean }>();

  onColorChange(key: string, value: string): void {
    this.colorChange.emit({ key, value });
  }

  onNumberChange(key: string, value: number): void {
    this.numberChange.emit({ key, value });
  }

  onBooleanChange(key: string, value: boolean): void {
    this.booleanChange.emit({ key, value });
  }

  getColorHex(color: THREE.Color): string {
    if (!color) return '#ffffff';
    return `#${color.getHexString()}`;
  }
}
