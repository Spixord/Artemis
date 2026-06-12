import { Injectable } from '@angular/core';
import { Mode } from '@core/mode/models/mode.model';
import { IModeController } from '@core/mode/types/mode-controller.types';

@Injectable({ providedIn: 'root' })
export class ModeControllerRegistry {
    private readonly controllers = new Map<Mode, IModeController>();

    register(controller: IModeController): void {
        this.controllers.set(controller.modeId, controller);
    }

    get(mode: Mode): IModeController | null {
        return this.controllers.get(mode) ?? null;
    }
}
