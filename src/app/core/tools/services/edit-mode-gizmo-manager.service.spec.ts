import { TestBed } from '@angular/core/testing';

import { EditModeGizmoManagerService } from './edit-mode-gizmo-manager.service';

describe('EditModeGizmoManagerService', () => {
  let service: EditModeGizmoManagerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(EditModeGizmoManagerService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
