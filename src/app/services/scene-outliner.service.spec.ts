import { TestBed } from '@angular/core/testing';

import { SceneOutlinerService } from './scene-outliner.service';

describe('SceneOutlinerService', () => {
  let service: SceneOutlinerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneOutlinerService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
