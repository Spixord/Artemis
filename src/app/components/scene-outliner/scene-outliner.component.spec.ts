import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SceneOutlinerComponent } from './scene-outliner.component';

describe('SceneOutlinerComponent', () => {
  let component: SceneOutlinerComponent;
  let fixture: ComponentFixture<SceneOutlinerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SceneOutlinerComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SceneOutlinerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
