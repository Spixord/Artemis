import { ComponentFixture, TestBed } from '@angular/core/testing';

import { VectorInputComponent } from './vector-input.component';

describe('VectorInputComponent', () => {
  let component: VectorInputComponent;
  let fixture: ComponentFixture<VectorInputComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [VectorInputComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(VectorInputComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
