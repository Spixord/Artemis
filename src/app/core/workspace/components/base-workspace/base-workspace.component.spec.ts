import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BaseWorkspaceComponent } from './base-workspace.component';

describe('BaseWorkspaceComponent', () => {
  let component: BaseWorkspaceComponent;
  let fixture: ComponentFixture<BaseWorkspaceComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BaseWorkspaceComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(BaseWorkspaceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
