import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ToolShelfComponent } from './tool-shelf.component';

describe('ToolShelfComponent', () => {
  let component: ToolShelfComponent;
  let fixture: ComponentFixture<ToolShelfComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ToolShelfComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ToolShelfComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
