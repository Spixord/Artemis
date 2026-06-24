import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ViewportGizmoComponent } from './viewport-gizmo.component';

describe('ViewportGizmoComponent', () => {
  let component: ViewportGizmoComponent;
  let fixture: ComponentFixture<ViewportGizmoComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ViewportGizmoComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ViewportGizmoComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
