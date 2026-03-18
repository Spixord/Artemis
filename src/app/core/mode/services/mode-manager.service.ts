import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, map, pairwise, startWith } from 'rxjs/operators';
import { Mode, ModeChange } from '../models/mode.model';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';

export type ModeWasmProvider = {
  load(): Promise<void> | void;

  unload(): Promise<void> | void;

  enterObject?(canonicalId: string): void;

  exitObject?(): void;
};

@Injectable({
  providedIn: 'root',
})
export class ModeManagerService {
  readonly modeChanges$: Observable<ModeChange>;
  private readonly _mode$ = new BehaviorSubject<Mode>(Mode.OBJECT);
  private modeValidator?: (mode: Mode) => boolean;

  private wasmProviders = new Set<ModeWasmProvider>();

  private readonly wasmLoaderService = inject(WasmLoaderService);

  constructor() {
    this.modeChanges$ = this._mode$.pipe(
      startWith<Mode | null>(null),
      pairwise(),
      map(([prev, curr]): ModeChange => ({ prev, current: curr as Mode })),
      distinctUntilChanged((a, b) => a.current === b.current && a.prev === b.prev),
    );
  }

  get mode$(): Observable<Mode> {
    return this._mode$.asObservable().pipe(distinctUntilChanged());
  }

  get mode(): Mode {
    return this._mode$.value;
  }

  isMode(m: Mode): boolean {
    return this._mode$.value === m;
  }

  setModeValidator(validator: (mode: Mode) => boolean): void {
    this.modeValidator = validator;
  }

  async setMode(m: Mode): Promise<void> {
    if (this.modeValidator && !this.modeValidator(m)) {
      return;
    }

    const prev = this._mode$.value;
    if (prev === m) {
      return;
    }

    if (prev === Mode.EDIT) {
      this.wasmLoaderService.setEditMode(false);
      await this.callProviders('unload');
    }

    this._mode$.next(m);

    if (m === Mode.EDIT) {
      this.wasmLoaderService.setEditMode(true);
      await this.callProviders('load');
    }
  }

  registerWasmProvider(p: ModeWasmProvider): void {
    this.wasmProviders.add(p);
  }

  unregisterWasmProvider(p: ModeWasmProvider): void {
    this.wasmProviders.delete(p);
  }

  notifyEnterObject(canonicalId: string): void {
    for (const p of this.wasmProviders) {
      try {
        p.enterObject?.(canonicalId);
      } catch (e) {
        console.warn('ModeManager: provider.enterObject error', e);
      }
    }
  }

  notifyExitObject(): void {
    for (const p of this.wasmProviders) {
      try {
        p.exitObject?.();
      } catch (e) {
        console.warn('ModeManager: provider.exitObject error', e);
      }
    }
  }

  private async callProviders(op: 'load' | 'unload'): Promise<void> {
    const calls: Promise<void>[] = [];
    for (const p of this.wasmProviders) {
      try {
        const res = op === 'load' ? p.load() : p.unload();
        if (res instanceof Promise) {
          calls.push(res.then(() => {}));
        }
      } catch (e) {
        console.error('ModeManager provider error', e);
      }
    }
    if (calls.length) {
      try {
        await Promise.all(calls);
      } catch (e) {
        console.warn('ModeManager: provider op rejected', e);
      }
    }
  }
}
