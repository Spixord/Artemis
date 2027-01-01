import { ComponentFixture, TestBed } from '@angular/core/testing';

import { RenderLayoutComponent } from './render-layout.component';

describe('RenderLayoutComponent', () => {
  let component: RenderLayoutComponent;
  let fixture: ComponentFixture<RenderLayoutComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RenderLayoutComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(RenderLayoutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
