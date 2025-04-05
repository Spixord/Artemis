import { TestBed } from '@angular/core/testing';

import { OutlineEffectService } from './outline-effect.service';

describe('OutlineEffectService', () => {
  let service: OutlineEffectService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(OutlineEffectService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
