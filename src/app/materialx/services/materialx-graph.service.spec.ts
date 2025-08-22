import { TestBed } from '@angular/core/testing';

import { MaterialxGraphService } from './materialx-graph.service';

describe('MaterialxGraphService', () => {
  let service: MaterialxGraphService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MaterialxGraphService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
