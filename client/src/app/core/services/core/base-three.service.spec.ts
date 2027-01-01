import { BaseThreeService } from '@services/core/base-three.service';
import {
  BufferAttribute,
  BufferGeometry,
  Material,
  Mesh,
  Object3D,
  Texture,
} from 'three';

type DisposableGeometry = Pick<
  BufferGeometry,
  'dispose' | 'attributes' | 'index'
>;

export type DisposableTexture = Pick<Texture, 'dispose' | 'isTexture'>;

export type DisposableMaterial = Pick<Material, 'dispose'> & {
  map?: DisposableTexture;
};

export type DisposableMesh = Pick<Mesh, 'geometry' | 'material' | 'parent'> & {
  geometry: DisposableGeometry;
  material: DisposableMaterial | DisposableMaterial[];
};

export type DisposableObject3D = Pick<Object3D, 'children' | 'parent'> & {
  isMesh?: boolean;
};

class TestThreeService extends BaseThreeService {
  callAddDisposable(fn: () => void) {
    this.addDisposable(fn);
  }

  callDisposeGeometry(geom: DisposableGeometry) {
    // compile-time structural check against BufferGeometry subset
    this.disposeGeometry(geom as BufferGeometry);
  }

  callDisposeMaterial(m: DisposableMaterial | DisposableMaterial[]) {
    this.disposeMaterial(m as Material | Material[]);
  }

  callDisposeMesh(mesh: DisposableMesh) {
    this.disposeMesh(mesh as any as Mesh);
  }

  callDisposeObject3D(obj: DisposableObject3D) {
    this.disposeObject3D(obj as Object3D);
  }

  callDisposeThreeResource(r: any) {
    this.disposeThreeResource(r);
  }

  callThrottled(limit: number) {
    return this.createThrottledSubject<number>(limit);
  }

  callDebounced(wait: number) {
    return this.createDebouncedSubject<number>(wait);
  }
}

describe('BaseThreeService', () => {
  let service: TestThreeService;

  beforeEach(() => {
    jest.useFakeTimers();
    service = new TestThreeService();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('adds and calls disposables on destroy', () => {
    const fn = jest.fn();
    service.callAddDisposable(fn);
    service.ngOnDestroy();
    expect(fn).toHaveBeenCalled();
    expect(service['disposables'].length).toBe(0);
  });

  it('disposes geometry safely', () => {
    const mockAttr = new BufferAttribute(new Float32Array([0]), 1);

    const geom: DisposableGeometry = {
      dispose: jest.fn(),
      attributes: { a: mockAttr },
      index: mockAttr,
    };

    service.callDisposeGeometry(geom);

    expect(geom.dispose).toHaveBeenCalled();
    expect(Object.keys(geom.attributes)).toHaveLength(0);
    expect(geom.index).toBeNull();
  });

  it('disposes single material and its textures', () => {
    const texture: DisposableTexture = {
      isTexture: true,
      dispose: jest.fn(),
    };
    const mat: DisposableMaterial = {
      dispose: jest.fn(),
      map: texture,
    };

    service.callDisposeMaterial(mat);

    expect(texture.dispose).toHaveBeenCalled();
    expect(mat.dispose).toHaveBeenCalled();
  });

  it('disposes array of materials', () => {
    const mats: DisposableMaterial[] = [
      { dispose: jest.fn(), map: { isTexture: true, dispose: jest.fn() } },
      { dispose: jest.fn(), map: { isTexture: true, dispose: jest.fn() } },
    ];
    service.callDisposeMaterial(mats);
    mats.forEach((m) => {
      expect(m.dispose).toHaveBeenCalled();
      expect(m.map?.dispose).toHaveBeenCalled();
    });
  });

  it('disposes mesh geometry/material and removes from parent', () => {
    const parent = { remove: jest.fn() };
    const mockAttr = new BufferAttribute(new Float32Array([0]), 1);

    const geom: DisposableGeometry = {
      dispose: jest.fn(),
      attributes: { a: mockAttr },
      index: mockAttr,
    };

    const texture: DisposableTexture = {
      isTexture: true,
      dispose: jest.fn(),
    };
    const mat: DisposableMaterial = {
      dispose: jest.fn(),
      map: texture,
    };

    const mesh: DisposableMesh = {
      geometry: geom as BufferGeometry,
      material: mat as Material,
      parent: parent as any,
    };
    service.callDisposeMesh(mesh);
    expect(mesh.geometry.dispose).toHaveBeenCalled();
    expect((mesh.material as any).dispose).toHaveBeenCalled();
    expect(parent.remove).toHaveBeenCalledWith(mesh);
  });

  it('recursively disposes Object3D tree and removes from parent', () => {
    const child: DisposableObject3D = {
      children: [],
      parent: { remove: jest.fn() } as any,
    };
    const parent: DisposableObject3D = {
      children: [child as Object3D],
      parent: { remove: jest.fn() } as any,
    };
    // stub disposeMesh to avoid extra calls when node is a Mesh
    jest.spyOn(service as any, 'disposeMesh').mockImplementation(() => {});
    service.callDisposeObject3D(parent);
    expect(parent.parent!.remove).toHaveBeenCalledWith(parent);
  });

  it('disposeThreeResource calls dispose when present and swallows errors', () => {
    const r1 = { dispose: jest.fn() };
    service.callDisposeThreeResource(r1);
    expect(r1.dispose).toHaveBeenCalled();

    const r2 = {
      dispose: jest.fn(() => {
        throw new Error('boom');
      }),
    };
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => service.callDisposeThreeResource(r2)).not.toThrow();
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('throttled subject throttles emissions', () => {
    const sub = service.callThrottled(50);
    const received: number[] = [];
    sub.subscribe((v) => received.push(v));

    sub.next(1);
    sub.next(2);
    jest.advanceTimersByTime(120);

    expect(received.length).toBe(1);
    sub.complete();
  });

  it('debounced subject emits last value after wait', () => {
    const sub = service.callDebounced(40);
    const received: number[] = [];
    sub.subscribe((v) => received.push(v));

    sub.next(1);
    jest.advanceTimersByTime(10);
    sub.next(2);
    jest.advanceTimersByTime(120);

    expect(received).toEqual([2]);
    sub.complete();
  });

  it('ngOnDestroy completes destroy$ and clears disposables even if a disposable throws', () => {
    const thrower = jest.fn(() => {
      throw new Error('boom');
    });
    service.callAddDisposable(thrower);
    const completeSpy = jest.spyOn((service as any).destroy$, 'complete');
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => service.ngOnDestroy()).not.toThrow();
    expect(completeSpy).toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
