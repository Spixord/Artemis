import { TestBed } from '@angular/core/testing';

import { SceneCoreService } from './scene-core.service';

describe('SceneCoreService', () => {
  let service: SceneCoreService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneCoreService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
