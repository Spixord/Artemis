import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBox,
  lucideCornerDownRight,
  lucideMousePointer2,
  lucideMove,
  lucideRotateCw,
  lucideScale,
  lucideScissors,
  lucideSlice,
  lucideSquareDashedBottom,
} from '@ng-icons/lucide';

import { ToolRegistryService } from '@core/tools/services/tool-registry.service';
import { Tool } from '@core/tools/models/tool.model';
import { ALL_MODE_TOOLS } from '@core/tools/configs';
import {
  ObjectSelectionService,
  TransformMode,
} from '@services/selection/object-selection.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { EditModeControllerService } from '@core/tools/services/edit-mode-controller.service';
import { EditOperation } from '@core/domains/modeling/types/edit-mode-operation.types';

@Component({
  selector: 'app-tool-shelf',
  standalone: true,
  imports: [CommonModule, NgIcon],
  providers: [
    provideIcons({
      lucideMousePointer2,
      lucideMove,
      lucideRotateCw,
      lucideScale,
      lucideBox,
      lucideSquareDashedBottom,
      lucideCornerDownRight,
      lucideSlice,
      lucideScissors,
    }),
  ],
  templateUrl: './tool-shelf.component.html',
  styleUrls: ['./tool-shelf.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolShelfComponent implements OnInit {
  private readonly toolRegistryService = inject(ToolRegistryService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly editModeControllerService = inject(
    EditModeControllerService,
  );
  private readonly modeManagerService = inject(ModeManagerService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly tools = signal<Tool[]>([]);
  protected readonly activeMode = signal<string>('select');

  ngOnInit(): void {
    this.toolRegistryService.registerMultipleModeTools(ALL_MODE_TOOLS);

    this.registerToolActions();

    // Subscribe to active tools based on current mode
    this.toolRegistryService.activeTools$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((tools) => {
        this.tools.set(tools);
      });
  }

  /**
   * Register action handlers for all tools
   */
  private registerToolActions(): void {
    this.toolRegistryService.registerToolActions({
      // Object mode tools
      select: () => this.setTransformMode('cursor'),
      translate: () => this.setTransformMode('translate'),
      rotate: () => this.setTransformMode('rotate'),
      scale: () => this.setTransformMode('scale'),

      // Edit mode tools
      extrude: () => this.activateEditModeTool(EditOperation.EXTRUDE),
      inset: () => this.activateEditModeTool(EditOperation.INSET),
      bevel: () => this.activateEditModeTool(EditOperation.BEVEL),
      'loop-cut': () => console.log('Loop cut tool - TODO'),
      knife: () => console.log('Knife tool - TODO'),
    });
  }

  /**
   * Activate an edit mode tool (extrude, inset, bevel, etc.)
   */
  private activateEditModeTool(operation: EditOperation): void {
    if (!this.modeManagerService.isMode(Mode.EDIT)) {
      console.warn(`${operation} tool only available in EDIT mode`);
      return;
    }

    // Deactivate any active transform gizmos
    this.objectSelectionService.setTransformMode('cursor');

    const selectedObject = this.objectSelectionService.getSelectedObject();
    if (!selectedObject) {
      console.warn(`No object selected for ${operation}`);
      return;
    }

    const selectedIndices =
      this.objectSelectionService.getSelectedSubElements();
    if (selectedIndices.length === 0) {
      console.warn(`No sub-elements selected for ${operation}`);
      return;
    }

    // START OPERATION with operation type parameter
    this.editModeControllerService.startOperation(
      operation,
      selectedObject as any,
      selectedIndices,
    );

    this.activeMode.set(operation);
  }

  /**
   * Execute a tool action
   */
  protected async onToolClick(tool: Tool): Promise<void> {
    await this.toolRegistryService.executeTool(tool.id);
  }

  /**
   * Set the transform mode (object mode tools)
   */
  private setTransformMode(mode: TransformMode): void {
    // If in edit mode with active gizmo, cancel it first
    if (
      this.modeManagerService.isMode(Mode.EDIT) &&
      this.editModeControllerService.isOperationActive()
    ) {
      this.editModeControllerService.cancelOperation();
    }

    this.activeMode.set(mode);
    this.objectSelectionService.setTransformMode(mode);
    this.sceneFacadeService.render();
    console.log('Transform mode set to:', mode);
  }

  /**
   * Check if a tool is currently active
   */
  protected isToolActive(tool: Tool): boolean {
    return this.activeMode() === tool.mode;
  }
}
