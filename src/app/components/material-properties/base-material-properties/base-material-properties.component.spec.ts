import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BaseMaterialPropertiesComponent } from './base-material-properties.component';

describe('BaseMaterialPropertiesComponent', () => {
  let component: BaseMaterialPropertiesComponent;
  let fixture: ComponentFixture<BaseMaterialPropertiesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BaseMaterialPropertiesComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(BaseMaterialPropertiesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
