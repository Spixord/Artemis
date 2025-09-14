import { TestBed } from '@angular/core/testing';

import { SceneSaveService } from './scene-save.service';

describe('SceneSaveService', () => {
  let service: SceneSaveService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneSaveService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
