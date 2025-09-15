import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DraggableNumberInputComponent } from './draggable-number-input.component';

describe('DraggableNumberInputComponent', () => {
  let component: DraggableNumberInputComponent;
  let fixture: ComponentFixture<DraggableNumberInputComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DraggableNumberInputComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(DraggableNumberInputComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
