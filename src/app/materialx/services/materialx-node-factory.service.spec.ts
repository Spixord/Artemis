import { TestBed } from '@angular/core/testing';

import { MaterialxNodeFactoryService } from './materialx-node-factory.service';

describe('MaterialxNodeFactoryService', () => {
  let service: MaterialxNodeFactoryService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MaterialxNodeFactoryService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
