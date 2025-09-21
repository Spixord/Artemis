import { TestBed } from '@angular/core/testing';

import { SceneExportService } from './scene-export.service';

describe('SceneExportService', () => {
  let service: SceneExportService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneExportService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
