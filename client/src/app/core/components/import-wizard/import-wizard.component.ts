import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { LayoutService } from '@services/core/layout.service';
import { SidebarPaneComponent } from '@components/sidebar-pane/sidebar-pane.component';
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-import-wizard',
    standalone: true,
    templateUrl: './import-wizard.component.html',
    imports: [SidebarPaneComponent, WorkspaceContainerComponent],
})
export class ImportWizardComponent {
    readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('fileInput');

    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly layoutService = inject(LayoutService);

    readonly gridColumns = computed(
        () => `${this.layoutService.leftContainerWidth()}px 1fr ${this.layoutService.rightContainerWidth()}px`,
    );

    private previewVfsPath: string | null = null;
    previewId: number | null = null;
    metadataJson = '{}';
    previewJson = '{}';

    async onFileSelected(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) {
            return;
        }

        const bytes = new Uint8Array(await file.arrayBuffer());
        const vfsPath = await this.wasmLoaderService.writeOcctTempFile(file.name, bytes);

        this.previewVfsPath = vfsPath;
        const raw = this.wasmLoaderService.dispatchPluginCommand('io.artemis.step-import', 'preview_file', {
            file_path: vfsPath,
            quality: 0.5,
        });
        console.log(raw);

        const resp = JSON.parse(raw) as {
            local_id: number;
            meta: unknown;
        };

        this.previewId = resp.local_id;
        this.metadataJson = JSON.stringify(resp.meta, null, 2);
        this.previewJson = JSON.stringify(resp, null, 2);

        input.value = '';
    }

    discard(): void {
        if (this.previewId === null) {
            return;
        }

        this.wasmLoaderService.dispatchPluginCommand('io.artemis.step-import', 'discard_preview', {
            session_id: this.previewId,
        });

        if (this.previewVfsPath) {
            this.wasmLoaderService.removeOcctTempFile(this.previewVfsPath);
        }

        this.previewId = null;
        this.previewVfsPath = null;
        this.metadataJson = '{}';
        this.previewJson = '{}';
    }

    commit(): void {
        if (this.previewId === null) {
            return;
        }

        const raw = this.wasmLoaderService.dispatchPluginCommand('io.artemis.step-import', 'finalize_preview', {
            session_id: this.previewId,
            apply_repair: true,
        });

        console.log('finalized import', JSON.parse(raw));

        if (this.previewVfsPath) {
            this.wasmLoaderService.removeOcctTempFile(this.previewVfsPath);
        }

        this.previewId = null;
        this.previewVfsPath = null;
    }
}
