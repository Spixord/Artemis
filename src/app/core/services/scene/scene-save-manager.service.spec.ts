import { TestBed } from '@angular/core/testing';

import { SceneSaveManagerService } from './scene-save-manager.service';

describe('SceneSaveManagerService', () => {
  let service: SceneSaveManagerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneSaveManagerService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
