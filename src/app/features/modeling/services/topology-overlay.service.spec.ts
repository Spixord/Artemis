import { TestBed } from '@angular/core/testing';

import { TopologyOverlayService } from './topology-overlay.service';

describe('TopologyOverlayService', () => {
  let service: TopologyOverlayService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(TopologyOverlayService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
