import { TestBed } from '@angular/core/testing';

import { HDRIService } from './hdri.service';

describe('HDRIService', () => {
  let service: HDRIService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(HDRIService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
