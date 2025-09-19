import { TestBed } from '@angular/core/testing';

import { WorkspaceInitializationService } from './workspace-initialization.service';

describe('WorkspaceInitializationService', () => {
  let service: WorkspaceInitializationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(WorkspaceInitializationService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
