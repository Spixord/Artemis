import { TestBed } from '@angular/core/testing';

import { MeshCreationService } from './mesh-creation.service';

describe('MeshCreationService', () => {
  let service: MeshCreationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MeshCreationService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
