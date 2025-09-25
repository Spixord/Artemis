import { ComponentFixture, TestBed } from '@angular/core/testing';

import { OverlaySwitcherComponent } from './overlay-switcher.component';

describe('OverlaySwitcherComponent', () => {
  let component: OverlaySwitcherComponent;
  let fixture: ComponentFixture<OverlaySwitcherComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OverlaySwitcherComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(OverlaySwitcherComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
