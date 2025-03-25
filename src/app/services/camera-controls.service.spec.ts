import { TestBed } from '@angular/core/testing';

import { CameraControlsService } from './camera-controls.service';

describe('CameraControlsService', () => {
  let service: CameraControlsService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CameraControlsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
