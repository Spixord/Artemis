import { TestBed } from '@angular/core/testing';

import { SceneSerializerService } from './scene-serializer.service';

describe('SceneSerializerService', () => {
  let service: SceneSerializerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SceneSerializerService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
