import { TestBed } from '@angular/core/testing';

import { GLTFExtendedExporterService } from './gltf-extended-exporter.service';

describe('GltfExtendedExporterService', () => {
  let service: GLTFExtendedExporterService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(GLTFExtendedExporterService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
