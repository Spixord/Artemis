import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class RenderControlService {
    private _paused$ = new BehaviorSubject<boolean>(false);
    readonly paused$ = this._paused$.asObservable();

    pause(): void {
        this._paused$.next(true);
    }

    resume(): void {
        this._paused$.next(false);
    }
}
