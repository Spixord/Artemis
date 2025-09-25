import { TestBed } from '@angular/core/testing';

import { EdgeOverlayService } from './edge-overlay.service';

describe('EdgeOverlayService', () => {
  let service: EdgeOverlayService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(EdgeOverlayService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
