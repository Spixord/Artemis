import { TestBed } from '@angular/core/testing';

import { BaseThreeService } from './base-three.service';

describe('BaseThreeService', () => {
  let service: BaseThreeService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(BaseThreeService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
