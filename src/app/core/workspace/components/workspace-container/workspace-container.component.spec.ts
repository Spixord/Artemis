import { ComponentFixture, TestBed } from '@angular/core/testing';

import { WorkspaceContainerComponent } from './workspace-container.component';

describe('WorkspaceContainerComponent', () => {
  let component: WorkspaceContainerComponent;
  let fixture: ComponentFixture<WorkspaceContainerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WorkspaceContainerComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(WorkspaceContainerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
