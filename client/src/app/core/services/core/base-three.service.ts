import { Injectable, OnDestroy } from '@angular/core';
import { debounceTime, Subject, throttleTime } from 'rxjs';
import * as THREE from 'three';

@Injectable()
export abstract class BaseThreeService implements OnDestroy {
    protected destroy$ = new Subject<void>();
    protected disposables: (() => void)[] = [];

    protected addDisposable(disposeFn: () => void): void {
        this.disposables.push(disposeFn);
    }

    protected disposeThreeResource(resource: any): void {
        if (resource?.dispose) {
            try {
                resource.dispose();
            } catch (error) {
                console.warn('Error disposing Three.js resource:', error);
            }
        }
    }

    protected disposeGeometry(geometry: THREE.BufferGeometry): void {
        if (!geometry) {
            return;
        }

        try {
            geometry.dispose();

            Object.keys(geometry.attributes).forEach((key) => {
                delete geometry.attributes[key];
            });

            if (geometry.index) {
                geometry.index = null;
            }
        } catch (error) {
            console.warn('Error disposing geometry:', error);
        }
    }

    protected disposeMaterial(material: THREE.Material | THREE.Material[]): void {
        if (!material) {
            return;
        }

        const materials = Array.isArray(material) ? material : [material];

        materials.forEach((mat) => {
            if (mat) {
                try {
                    Object.values(mat).forEach((prop) => {
                        if (prop?.isTexture) {
                            prop.dispose();
                        }
                    });
                    mat.dispose();
                } catch (error) {
                    console.warn('Error disposing material:', error);
                }
            }
        });
    }

    protected disposeMesh(mesh: THREE.Mesh): void {
        if (!mesh) {
            return;
        }

        this.disposeGeometry(mesh.geometry);
        this.disposeMaterial(mesh.material);

        if (mesh.parent) {
            mesh.parent.remove(mesh);
        }
    }

    protected disposeObject3D(object: THREE.Object3D): void {
        if (!object) {
            return;
        }

        const children = [...object.children];
        children.forEach((child) => {
            this.disposeObject3D(child);
        });

        if (object instanceof THREE.Mesh) {
            this.disposeMesh(object);
        }

        if (object.parent) {
            object.parent.remove(object);
        }
    }

    protected createThrottledSubject<T>(limit: number): Subject<T> {
        const subject = new Subject<T>();
        const throttledSubject = subject.pipe(throttleTime(limit));

        this.addDisposable(() => {
            subject.complete();
        });

        return {
            next: (value: T) => subject.next(value),
            pipe: throttledSubject.pipe.bind(throttledSubject),
            subscribe: throttledSubject.subscribe.bind(throttledSubject),
            complete: () => subject.complete(),
            unsubscribe: () => subject.complete(),
        } as Subject<T>;
    }

    protected createDebouncedSubject<T>(wait: number): Subject<T> {
        const subject = new Subject<T>();
        const debouncedSubject = subject.pipe(debounceTime(wait));

        this.addDisposable(() => {
            subject.complete();
        });

        return {
            next: (value: T) => subject.next(value),
            pipe: debouncedSubject.pipe.bind(debouncedSubject),
            subscribe: debouncedSubject.subscribe.bind(debouncedSubject),
            complete: () => subject.complete(),
            unsubscribe: () => subject.complete(),
        } as Subject<T>;
    }

    ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();

        this.disposables.forEach((disposeFn) => {
            try {
                disposeFn();
            } catch (error) {
                console.warn('Error during disposal:', error);
            }
        });
        this.disposables.length = 0;
    }
}
