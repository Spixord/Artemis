import { TestBed } from '@angular/core/testing';

import { EditModeControllerService } from './edit-mode-controller.service';

describe('EditModeControllerService', () => {
  let service: EditModeControllerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(EditModeControllerService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
