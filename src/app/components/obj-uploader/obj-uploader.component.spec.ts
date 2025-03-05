import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ObjUploaderComponent } from './obj-uploader.component';

describe('ObjUploaderComponent', () => {
  let component: ObjUploaderComponent;
  let fixture: ComponentFixture<ObjUploaderComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ObjUploaderComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ObjUploaderComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
