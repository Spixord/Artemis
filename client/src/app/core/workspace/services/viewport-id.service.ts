import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ViewportIdService {
    static readonly NONE = 1 as const;

    private nextId = 2;

    allocate(): number {
        return this.nextId++;
    }

    /**
     * Release an ID when its tab is destroyed.
     * Currently a no-op (IDs are never reused) but kept as an explicit
     * lifecycle hook so future WASM teardown calls can be added here.
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    release(_id: number): void {
        // intentional no-op – see class comment
    }
}
