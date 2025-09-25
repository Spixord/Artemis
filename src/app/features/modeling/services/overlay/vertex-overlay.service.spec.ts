import { TestBed } from '@angular/core/testing';

import { VertexOverlayService } from './vertex-overlay.service';

describe('VertexOverlayService', () => {
  let service: VertexOverlayService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(VertexOverlayService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
