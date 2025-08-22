import { TestBed } from '@angular/core/testing';

import { MaterialxService } from './materialx.service';

describe('MaterialxService', () => {
  let service: MaterialxService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MaterialxService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
