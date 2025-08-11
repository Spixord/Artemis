import { TestBed } from '@angular/core/testing';

import { ViewportShadingService } from './viewport-shading.service';

describe('ViewportShadingService', () => {
  let service: ViewportShadingService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ViewportShadingService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
