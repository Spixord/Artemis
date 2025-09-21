import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ViewportShadingComponent } from './viewport-shading.component';

describe('ViewportShadingComponent', () => {
  let component: ViewportShadingComponent;
  let fixture: ComponentFixture<ViewportShadingComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ViewportShadingComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ViewportShadingComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
