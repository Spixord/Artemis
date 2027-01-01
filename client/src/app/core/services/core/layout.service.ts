import { computed, Injectable, signal } from '@angular/core';
import { DEFAULT_LAYOUT_CONFIGS, LayoutConfig } from '@core/workspace/models/workspace';

@Injectable({ providedIn: 'root' })
export class LayoutService {
  private readonly _leftContainerWidth = signal<number>(0);
  private readonly _rightContainerWidth = signal<number>(0);

  readonly leftContainerWidth = this._leftContainerWidth.asReadonly();
  readonly rightContainerWidth = this._rightContainerWidth.asReadonly();

  readonly activeConfig = signal<LayoutConfig>(DEFAULT_LAYOUT_CONFIGS['editor']);

  readonly gridTemplate = computed(() => {
    const config = this.activeConfig();
    const left = config.containers['main-left'].visible ? `${this._leftContainerWidth()}px` : '0px';
    const right = config.containers['main-right'].visible ? `${this._rightContainerWidth()}px` : '0px';
    return `${left} 1fr ${right}`;
  });

  setConfiguration(configId: string): void {
    const config = DEFAULT_LAYOUT_CONFIGS[configId];
    if (config) {
      this.activeConfig.set(config);
      this._leftContainerWidth.set(config.containers['main-left'].visible ? config.containers['main-left'].width : 0);
      this._rightContainerWidth.set(
        config.containers['main-right'].visible ? config.containers['main-right'].width : 0,
      );
    }
  }

  updateWidth(container: 'main-left' | 'main-right', newWidth: number): void {
    const config = this.activeConfig().containers[container];
    const snapThreshold = config.minWidth * 0.5;

    let target: number;
    if (newWidth < snapThreshold) {
      target = 0;
    } else {
      target = Math.max(config.minWidth, Math.min(newWidth, config.maxWidth));
    }

    if (container === 'main-left') {
      this._leftContainerWidth.set(target);
    } else {
      this._rightContainerWidth.set(target);
    }
  }

  toggle(container: 'main-left' | 'main-right'): void {
    const current = container === 'main-left' ? this._leftContainerWidth() : this._rightContainerWidth();
    const min = this.activeConfig().containers[container].minWidth;
    this.updateWidth(container, current <= 0 ? min : 0);
  }
}
