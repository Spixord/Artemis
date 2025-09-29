import { TestBed } from '@angular/core/testing';

import { FaceOverlayService } from './face-overlay.service';

describe('FaceOverlayService', () => {
  let service: FaceOverlayService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(FaceOverlayService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
