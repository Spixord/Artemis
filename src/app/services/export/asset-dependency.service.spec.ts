import { TestBed } from '@angular/core/testing';

import { AssetDependencyService } from './asset-dependency.service';

describe('AssetDependencyService', () => {
  let service: AssetDependencyService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(AssetDependencyService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
