import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MeshStandardMaterialPropertiesComponent } from './mesh-standard-material-properties.component';

describe('MeshStandardMaterialPropertiesComponent', () => {
  let component: MeshStandardMaterialPropertiesComponent;
  let fixture: ComponentFixture<MeshStandardMaterialPropertiesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MeshStandardMaterialPropertiesComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MeshStandardMaterialPropertiesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
