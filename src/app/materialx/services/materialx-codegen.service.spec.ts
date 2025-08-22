import { TestBed } from '@angular/core/testing';

import { MaterialxCodegenService } from './materialx-codegen.service';

describe('MaterialxCodegenService', () => {
  let service: MaterialxCodegenService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MaterialxCodegenService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
