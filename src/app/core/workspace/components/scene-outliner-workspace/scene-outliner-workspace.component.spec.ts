import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SceneOutlinerWorkspaceComponent } from './scene-outliner-workspace.component';

describe('SceneOutlinerWorkspaceComponent', () => {
  let component: SceneOutlinerWorkspaceComponent;
  let fixture: ComponentFixture<SceneOutlinerWorkspaceComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SceneOutlinerWorkspaceComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SceneOutlinerWorkspaceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
