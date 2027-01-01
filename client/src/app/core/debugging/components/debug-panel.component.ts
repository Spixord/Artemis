import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WasmDebugApiService } from '@services/core/wasm/api/wasm-debug-api.service';
import {
    ArtemisDropdownComponent,
    ArtemisDropdownPanelDirective,
    ArtemisDropdownTriggerDirective,
} from '@shared/components/dropdown';
import { ArtemisButtonComponent } from '@shared/components/button';
import { ArtemisTextComponent } from '@shared/components/text';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronDown } from '@ng-icons/lucide';

type DebugValue =
    | { type: 'Note'; value: string }
    | { type: 'U32'; value: number }
    | { type: 'U32List'; value: number[] }
    | { type: 'Rect'; value: [number, number, number, number] }
    | { type: 'Text'; value: string }
    | { type: 'Flag'; value: { name: string; value: boolean } }
    | { type: 'Json'; value: any }
    | { type: string; value: any };

type DebugRecord = {
    seq: number;
    capture_id?: number;
    frame_index?: number;
    channel: string;
    stage: string;
    value: DebugValue;
    ts_ms?: number;
    viewport_id?: number;
    mesh_handle?: number;
    object_handle?: number;
};

type DebugFrame = {
    frame_index: number;
    capture_id?: number;
    records: DebugRecord[];
};

@Component({
    selector: 'artemis-debug-panel',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        ArtemisDropdownComponent,
        ArtemisButtonComponent,
        ArtemisDropdownTriggerDirective,
        ArtemisDropdownPanelDirective,
        ArtemisTextComponent,
        NgIcon,
    ],
    providers: [
        provideIcons({
            lucideChevronDown,
        }),
    ],
    templateUrl: './debug-panel.component.html',
    styleUrls: ['./debug-panel.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DebugPanelComponent implements OnInit, OnDestroy {
    private readonly wasmDebugApiService = inject(WasmDebugApiService);
    private readonly cdr = inject(ChangeDetectorRef);

    enabled = false;
    activeTab: 'log' | 'texture' = 'log';

    frame: DebugFrame | null = null;
    filteredRecords: DebugRecord[] = [];

    channelFilter = '';
    allChannels: string[] = [];

    textureNames: string[] = [];
    selectedTexture = '';
    capturedImageUrl: string | null = null;
    capturingTexture = false;

    private pollTimer: ReturnType<typeof setInterval> | null = null;
    private lastFrameIndex: number | null = null;

    private pulling = false;

    private lastBoxRect: [number, number, number, number] | null = null;

    ngOnInit(): void {
        this.refreshTextureNames();
    }

    ngOnDestroy(): void {
        this.stopPolling();
    }

    toggleDebug(): void {
        this.enabled = !this.enabled;
        void this.safeCall(() => this.wasmDebugApiService.debugSetEnabled(this.enabled));

        if (this.enabled) {
            this.startPolling();
            this.refreshTextureNames();
        } else {
            this.stopPolling();
        }

        this.cdr.markForCheck();
    }

    async flush(): Promise<void> {
        await this.safeCall(() => this.wasmDebugApiService.debugFlush());
        await this.pullFrame();
    }

    clear(): void {
        void this.safeCall(() => this.wasmDebugApiService.debugClear());
        this.frame = null;
        this.filteredRecords = [];
        this.allChannels = [];
        this.lastFrameIndex = null;
        this.cdr.markForCheck();
    }

    private syncLastBoxRectFromFrame(): void {
        if (!this.frame) {
            this.lastBoxRect = null;
            return;
        }

        for (let i = this.frame.records.length - 1; i >= 0; i--) {
            const rec = this.frame.records[i];
            if (
                rec.channel === 'Pick' &&
                rec.stage === 'pick::box_dispatched' &&
                rec.value?.type === 'Rect' &&
                Array.isArray(rec.value.value) &&
                rec.value.value.length === 4
            ) {
                this.lastBoxRect = rec.value.value as [number, number, number, number];
                return;
            }
        }

        this.lastBoxRect = null;
    }

    refreshTextureNames(): void {
        try {
            this.textureNames = this.wasmDebugApiService.debugListTextures();
            if (!this.selectedTexture && this.textureNames.length > 0) {
                this.selectedTexture = this.textureNames[0];
            }
            this.cdr.markForCheck();
        } catch {
            this.textureNames = [];
        }
    }

    async captureTexture(): Promise<void> {
        if (!this.selectedTexture || this.capturingTexture) {
            return;
        }

        this.capturingTexture = true;
        this.cdr.markForCheck();

        try {
            const raw = await this.wasmDebugApiService.debugCaptureTexture(this.selectedTexture);
            const image = this.decodeTextureCapture(raw);

            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;

            const ctx = canvas.getContext('2d');
            if (!ctx) {
                throw new Error('2D context unavailable');
            }

            const data = new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height);
            ctx.putImageData(data, 0, 0);

            this.capturedImageUrl = canvas.toDataURL('image/png');
        } catch (e) {
            console.error('debug texture capture failed', e);
            this.capturedImageUrl = null;
        } finally {
            this.capturingTexture = false;
            this.cdr.markForCheck();
        }
    }

    setChannelFilter(channel: string): void {
        this.channelFilter = channel;
        this.applyFilter();
        this.cdr.markForCheck();
    }

    clearChannelFilter(): void {
        this.channelFilter = '';
        this.applyFilter();
        this.cdr.markForCheck();
    }

    formatValue(value: DebugValue): string {
        switch (value.type) {
            case 'Note':
            case 'Text':
                return String(value.value);

            case 'U32':
                return String(value.value);

            case 'U32List': {
                const arr = value.value as number[];
                const preview = arr.slice(0, 12).join(', ');
                return arr.length > 12 ? `[${preview}, …] (${arr.length})` : `[${preview}] (${arr.length})`;
            }

            case 'Rect': {
                const r = value.value as [number, number, number, number];
                return `[${r[0]}, ${r[1]}, ${r[2]}, ${r[3]}]`;
            }

            case 'Flag':
                return `${value.value.name}: ${value.value.value}`;

            case 'Json':
                try {
                    return JSON.stringify(value.value);
                } catch {
                    return '[unserializable json]';
                }

            default:
                try {
                    return JSON.stringify(value);
                } catch {
                    return '[unserializable value]';
                }
        }
    }

    private startPolling(): void {
        this.stopPolling();
        this.pollTimer = setInterval(() => this.pullFrame(), 300);
    }

    private stopPolling(): void {
        if (this.pollTimer !== null) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    private async pullFrame(): Promise<void> {
        if (!this.enabled || this.pulling) {
            return;
        }

        this.pulling = true;

        try {
            const raw = await this.wasmDebugApiService.debugGetLastFrame();

            if (!this.enabled || !raw || raw === 'null') {
                return;
            }

            const frame = JSON.parse(raw) as DebugFrame;
            if (this.lastFrameIndex === frame.frame_index) {
                return;
            }

            this.lastFrameIndex = frame.frame_index;
            this.frame = frame;
            this.syncLastBoxRectFromFrame();
            this.allChannels = Array.from(new Set(frame.records.map((r) => r.channel))).sort();
            this.applyFilter();
            this.cdr.markForCheck();
        } catch (e) {
            console.error('debug frame parse failed', e);
        } finally {
            this.pulling = false;
        }
    }

    private applyFilter(): void {
        if (!this.frame) {
            this.filteredRecords = [];
            return;
        }

        this.filteredRecords = this.channelFilter
            ? this.frame.records.filter((r) => r.channel === this.channelFilter)
            : [...this.frame.records];
    }

    private decodeTextureCapture(raw: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
        if (raw.byteLength < 4) {
            throw new Error('invalid texture capture payload');
        }

        const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
        const metaLen = view.getUint32(0, true);

        if (raw.byteLength < 4 + metaLen) {
            throw new Error('invalid texture capture meta length');
        }

        const metaBytes = raw.slice(4, 4 + metaLen);
        const metaText = new TextDecoder().decode(metaBytes);
        const meta = JSON.parse(metaText) as { width: number; height: number };

        const rgba = raw.slice(4 + metaLen);
        return {
            width: meta.width,
            height: meta.height,
            rgba,
        };
    }

    private async safeCall(fn: () => void | Promise<void>): Promise<void> {
        try {
            await fn();
        } catch (e) {
            console.error(e);
        }
    }
}
