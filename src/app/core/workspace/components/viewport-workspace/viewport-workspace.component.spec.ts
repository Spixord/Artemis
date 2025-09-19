import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ViewportWorkspaceComponent } from './viewport-workspace.component';

describe('ViewportWorkspaceComponent', () => {
  let component: ViewportWorkspaceComponent;
  let fixture: ComponentFixture<ViewportWorkspaceComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ViewportWorkspaceComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ViewportWorkspaceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
