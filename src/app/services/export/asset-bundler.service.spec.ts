import { TestBed } from '@angular/core/testing';

import { AssetBundlerService } from './asset-bundler.service';

describe('AssetBundlerService', () => {
  let service: AssetBundlerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(AssetBundlerService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
