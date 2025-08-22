import { TestBed } from '@angular/core/testing';

import { MaterialxDocumentService } from './materialx-document.service';

describe('MaterialxDocumentService', () => {
  let service: MaterialxDocumentService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MaterialxDocumentService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
