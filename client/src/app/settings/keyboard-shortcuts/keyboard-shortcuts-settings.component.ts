import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ALL_MODE_TOOLS } from '@core/tools';
import { SCOPE_LABELS, ShortcutScope } from '@core/tools/shortcuts/shortcut.types';
import { ArtemisShortcutKeysComponent } from '@shared/components/shortcut-keys/shortcut-keys.component';
import { ToolShortcutService } from '@core/tools/shortcuts/services/tool-shortcut.service';

const TOOL_TITLES = new Map(
    ALL_MODE_TOOLS.flatMap((m) => m.tools)
        .flatMap((t) => [t, ...(t.children ?? [])])
        .map((t) => [t.id, t.title]),
);

@Component({
    selector: 'artemis-keyboard-shortcuts-settings',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ArtemisShortcutKeysComponent],
    templateUrl: './keyboard-shortcuts-settings.component.html',
})
export class KeyboardShortcutsSettingsComponent {
    private readonly toolShortcutService = inject(ToolShortcutService);

    protected readonly groups = computed(() =>
        (Object.keys(SCOPE_LABELS) as ShortcutScope[]).map((scope) => ({
            scope,
            label: SCOPE_LABELS[scope],
            rows: Object.entries(this.toolShortcutService.bindings()[scope]).map(([id, chord]) => ({
                id,
                chord,
                title: TOOL_TITLES.get(id) ?? id,
            })),
        })),
    );
}
