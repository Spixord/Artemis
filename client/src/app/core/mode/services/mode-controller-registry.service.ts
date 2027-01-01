import { Injectable } from '@angular/core';
import { Mode } from '@core/mode/models/mode.model';
import { IModeController } from '@core/mode/types/mode-controller.types';

type RegisteredController = {
    viewportId: number;
    controller: IModeController;
};

@Injectable({
    providedIn: 'root',
})
export class ModeControllerRegistry {
    private readonly controllers = new Map<number, Map<Mode, IModeController>>();

    register(viewportId: number, controller: IModeController): void {
        let viewportControllers = this.controllers.get(viewportId);

        if (!viewportControllers) {
            viewportControllers = new Map();
            this.controllers.set(viewportId, viewportControllers);
        }

        viewportControllers.set(controller.modeId, controller);
    }

    unregister(viewportId: number, mode: Mode): void {
        this.controllers.get(viewportId)?.delete(mode);
    }

    get(viewportId: number, mode: Mode): IModeController | null {
        return this.controllers.get(viewportId)?.get(mode) ?? null;
    }

    unregisterViewport(viewportId: number): void {
        this.controllers.delete(viewportId);
    }
}
