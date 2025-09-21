import { TestBed } from '@angular/core/testing';

import { SceneLoaderService } from './scene-loader.service';

describe('SceneLoaderService', () => {
  let service: SceneLoaderService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneLoaderService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
