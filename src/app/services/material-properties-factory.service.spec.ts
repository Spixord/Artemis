import { TestBed } from '@angular/core/testing';

import { MaterialPropertiesFactoryService } from './material-properties-factory.service';

describe('MaterialPropertiesFactoryService', () => {
  let service: MaterialPropertiesFactoryService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MaterialPropertiesFactoryService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
