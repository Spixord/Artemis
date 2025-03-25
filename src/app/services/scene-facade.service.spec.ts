import { TestBed } from '@angular/core/testing';

import { SceneFacadeService } from './scene-facade.service';

describe('SceneFacadeService', () => {
  let service: SceneFacadeService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneFacadeService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
