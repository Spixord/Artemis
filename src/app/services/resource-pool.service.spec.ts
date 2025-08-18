import { TestBed } from '@angular/core/testing';

import { ResourcePoolService } from './resource-pool.service';

describe('ResourcePoolService', () => {
  let service: ResourcePoolService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ResourcePoolService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
