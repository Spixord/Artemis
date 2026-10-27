import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
    HeaderAction,
    IDomainConfig,
    InputValueChangeEvent,
    Node,
    NodeInput,
    NodeOutput,
    SocketEvent,
} from '../../types/node-graph.types';
import { DomainRegistryService } from '../../services/domain-registry.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { tablerX } from '@ng-icons/tabler-icons';
import { lucideCheck, lucideChevronDown, lucideEye, lucideEyeOff } from '@ng-icons/lucide';
import { DraggableNumberInputComponent } from './draggable-number-input/draggable-number-input.component';
import {
    getInputKind,
    getNumericBounds,
    getNumericStep,
    isDropdownInput,
    isIntegerInput,
} from '../../utils/node-input.utils';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { ArtemisButtonComponent } from '@shared/components/button';
import {
    ArtemisDropdownComponent,
    ArtemisDropdownPanelDirective,
    ArtemisDropdownTriggerDirective,
} from '@shared/components/dropdown';
import { OcctWasmApiService } from '@app/plugins/cad/services/occt-wasm-api.service';

type VectorAxis = 'x' | 'y' | 'z' | 'w';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-generic-node',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        NgIcon,
        DraggableNumberInputComponent,
        ArtemisButtonComponent,
        ArtemisDropdownComponent,
        ArtemisDropdownPanelDirective,
        ArtemisDropdownTriggerDirective,
    ],
    viewProviders: [provideIcons({ tablerX, lucideEye, lucideEyeOff, lucideChevronDown, lucideCheck })],
    templateUrl: './generic-node.component.html',
    styleUrl: 'generic-node.component.css',
})
export class GenericNodeComponent {
    readonly node = input.required<Node>();
    readonly isSelected = input(false);
    readonly isConnecting = input(false);
    readonly connectionStart = input<SocketEvent | null>(null);

    readonly nodeSelect = output<number>();
    readonly nodeDelete = output<number>();
    readonly nodeDblClick = output<number>();
    readonly socketMouseDown = output<SocketEvent>();
    readonly socketMouseEnter = output<SocketEvent>();
    readonly socketMouseLeave = output<SocketEvent>();
    readonly socketMouseUp = output<SocketEvent>();
    readonly inputValueChange = output<InputValueChangeEvent>();
    readonly customAction = output<{ nodeId: number; actionId: string }>();

    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly occtWasmApiService = inject(OcctWasmApiService);

    get domainConfig(): IDomainConfig | null {
        return this.domainRegistryService.getDomainConfig();
    }

    get headerActions(): HeaderAction[] {
        return this.domainConfig?.nodeRenderer?.getHeaderActions?.(this.node()) || [];
    }

    get socketColorMap(): Map<string, string> {
        return this.domainRegistryService.getSocketColorMap();
    }

    get customHeader() {
        return this.domainConfig?.nodeRenderer?.renderNodeHeader?.(this.node());
    }

    get customBody() {
        return this.domainConfig?.nodeRenderer?.renderNodeBody?.(this.node());
    }

    get nodeClasses(): string {
        const base = 'bg-graph-node-surface rounded-lg shadow-lg min-w-[200px] select-none';

        const custom = this.domainConfig?.nodeRenderer?.getNodeCSSClasses?.(this.node()) ?? '';

        const state = {
            'ring-2 ring-yellow-500 shadow-yellow-500/50':
                this.isConnecting() && this.canValidateConnection() === 'none',

            'ring-2 !ring-green-500 shadow-green-500/50':
                this.isConnecting() && this.canValidateConnection() === 'valid',

            'ring-2 ring-red-500 shadow-red-500/50': this.isConnecting() && this.canValidateConnection() === 'invalid',
        };

        return [
            base,
            custom,
            Object.keys(state)
                .filter((key) => state[key as keyof typeof state])
                .join(' '),
        ]
            .filter(Boolean)
            .join(' ');
    }

    getBooleanLabel(nodeInput: NodeInput): string {
        return this.isBooleanOptionSelected(nodeInput, true) ? 'True' : 'False';
    }

    isBooleanOptionSelected(nodeInput: NodeInput, value: boolean): boolean {
        const currentValue = nodeInput.value === true || nodeInput.value === 'true';

        return currentValue === value;
    }

    getDropdownLabel(nodeInput: NodeInput): string {
        const selected = (nodeInput.options ?? []).find((option) => Object.is(option.value, nodeInput.value));

        return selected?.label ?? (nodeInput.value == null ? 'Select option' : String(nodeInput.value));
    }

    isDropdownOptionSelected(nodeInput: NodeInput, value: unknown): boolean {
        return Object.is(nodeInput.value, value);
    }

    formatName(str: string): string {
        return str
            .replace(/^ND_/, '')
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());
    }

    getScalarInputs(): NodeInput[] {
        return this.node().inputs?.filter((i) => getInputKind(i) !== 'vector') || [];
    }

    getVectorInputs(): NodeInput[] {
        return this.node().inputs?.filter((i) => getInputKind(i) === 'vector') || [];
    }

    inputKind(nodeInput: NodeInput) {
        return getInputKind(nodeInput);
    }

    isNumericInput(nodeInput: NodeInput): boolean {
        return getInputKind(nodeInput) === 'numeric';
    }

    isIntegerInput(nodeInput: NodeInput): boolean {
        return isIntegerInput(nodeInput);
    }

    getNumericStep(nodeInput: NodeInput): number {
        return getNumericStep(nodeInput);
    }

    getNumericBounds(nodeInput: NodeInput) {
        return getNumericBounds(nodeInput);
    }

    getOrderedScalarInputs(): NodeInput[] {
        const inputs = this.getScalarInputs();
        const selectLike = (i: NodeInput) => ['boolean', 'dropdown'].includes(getInputKind(i));
        return [...inputs].sort((a, b) => Number(selectLike(b)) - Number(selectLike(a)));
    }

    getSocketColor(type: string): string {
        return this.socketColorMap.get(type) || '#6b7280';
    }

    canValidateConnection(): 'valid' | 'invalid' | 'none' {
        if (!this.isConnecting() || !this.connectionStart()) {
            return 'none';
        }
        return this.findCompatibleSocket() ? 'valid' : 'invalid';
    }

    private findCompatibleSocket(): NodeInput | NodeOutput | null {
        const start = this.connectionStart();
        if (!start) {
            return null;
        }

        const node = this.node();
        const targetSockets = start.type === 'output' ? node.inputs : node.outputs;

        return targetSockets.find((s) => start.socketType === s.type) || null;
    }

    onNodeClick(event: MouseEvent): void {
        event.stopPropagation();
        this.nodeSelect.emit(this.node().nodeId);
    }

    onNodeDblClick(event: MouseEvent): void {
        event.stopPropagation();
        this.nodeDblClick.emit(this.node().nodeId);
    }

    onDeleteClick(event: MouseEvent): void {
        event.stopPropagation();
        this.nodeDelete.emit(this.node().nodeId);
    }

    onHeaderActionClick(event: MouseEvent, action: HeaderAction): void {
        event.stopPropagation();

        const node = this.node();
        void action.handler?.(node);

        this.customAction.emit({ nodeId: this.node().nodeId, actionId: action.id });
    }

    onSocketMouseDown(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
        event.stopPropagation();
        event.preventDefault();

        if (type === 'input' && (socket as NodeInput).connected && (socket as NodeInput).connectionId) {
            this.socketMouseDown.emit({
                nodeId: this.node().nodeId,
                socketId: socket.id,
                socketType: socket.type,
                type: 'disconnect',
                event,
                connectionId: (socket as NodeInput).connectionId,
            });
            return;
        }

        const socketRect = (event.target as HTMLElement).getBoundingClientRect();
        this.socketMouseDown.emit({
            nodeId: this.node().nodeId,
            socketId: socket.id,
            socketType: socket.type,
            type,
            event,
            socketPos: { x: socketRect.left + socketRect.width / 2, y: socketRect.top + socketRect.height / 2 },
        });
    }

    onSocketMouseEnter(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
        const socketRect = (event.target as HTMLElement).getBoundingClientRect();
        this.socketMouseEnter.emit({
            nodeId: this.node().nodeId,
            socketId: socket.id,
            socketType: socket.type,
            type,
            event,
            socketPos: { x: socketRect.left + socketRect.width / 2, y: socketRect.top + socketRect.height / 2 },
        });
    }

    onSocketMouseLeave(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
        this.socketMouseLeave.emit({
            nodeId: this.node().nodeId,
            socketId: socket.id,
            socketType: socket.type,
            type,
            event,
        });
    }

    onSocketMouseUp(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
        event.stopPropagation();
        const socketRect = (event.target as HTMLElement).getBoundingClientRect();
        this.socketMouseUp.emit({
            nodeId: this.node().nodeId,
            socketId: socket.id,
            socketType: socket.type,
            type,
            event,
            socketPos: { x: socketRect.left + socketRect.width / 2, y: socketRect.top + socketRect.height / 2 },
        });
    }

    onInputValueChange(inputName: string, event: Event, inputType: string): void {
        const target = event.target as HTMLInputElement | null;
        if (!target) {
            return;
        }

        const value = this.parseInputValue(target.value, inputType);
        this.inputValueChange.emit({ nodeId: this.node().nodeId, inputName, value, inputType });
    }

    onDraggableValueChange(inputName: string, value: number, inputType: string): void {
        this.inputValueChange.emit({ nodeId: this.node().nodeId, inputName, value, inputType });
    }

    onSelectValueChange(inputName: string, value: any, inputType: string): void {
        const parsed = this.parseInputValue(value, inputType);
        this.inputValueChange.emit({ nodeId: this.node().nodeId, inputName, value: parsed, inputType });
    }

    async onFileInputChange(inputName: string, event: Event, inputType: string): Promise<void> {
        const target = event.target as HTMLInputElement | null;
        const file = target?.files?.[0];
        if (!file) {
            return;
        }

        const bytes = new Uint8Array(await file.arrayBuffer());
        const vfsPath = await this.occtWasmApiService.writeOcctTempFile(file.name, bytes);

        this.inputValueChange.emit({ nodeId: this.node().nodeId, inputName, value: vfsPath, inputType });

        if (target) {
            target.value = '';
        }
    }

    getVectorAxes(nodeInput: NodeInput): VectorAxis[] {
        switch (nodeInput.type) {
            case 'vector2':
                return ['x', 'y'];
            case 'vector3':
            case 'Vec3':
                return ['x', 'y', 'z'];
            case 'vector4':
                return ['x', 'y', 'z', 'w'];
            default:
                return [];
        }
    }

    private normalizeVectorValue(value: unknown, length: number): number[] {
        if (Array.isArray(value)) {
            return Array.from({ length }, (_, i) => Number(value[i] ?? 0));
        }

        if (value && typeof value === 'object') {
            const v = value as Record<string, unknown>;
            return [Number(v['x'] ?? 0), Number(v['y'] ?? 0), Number(v['z'] ?? 0), Number(v['w'] ?? 0)].slice(
                0,
                length,
            );
        }

        return Array.from({ length }, () => 0);
    }

    getVectorComponentValue(input: NodeInput, index: number): number {
        const axes = this.getVectorAxes(input);
        const values = this.normalizeVectorValue(input.value, axes.length);
        return values[index] ?? 0;
    }

    onVectorComponentChange(input: NodeInput, index: number, value: number): void {
        const axes = this.getVectorAxes(input);
        const next = this.normalizeVectorValue(input.value, axes.length);
        next[index] = value;

        this.inputValueChange.emit({
            nodeId: this.node().nodeId,
            inputName: input.name,
            value: next,
            inputType: input.type,
        });
    }

    displayFileName(value: unknown): string {
        if (typeof value !== 'string' || !value) {
            return 'Select STEP / STL';
        }
        const parts = value.split(/[/\\]/);
        return parts[parts.length - 1] || value;
    }

    private parseInputValue(raw: any, inputType: string): string | number | boolean | number[] | null {
        if (raw === '' || raw === null || raw === undefined) {
            return null;
        }

        switch (inputType) {
            case 'int':
            case 'select':
                return typeof raw === 'number' ? raw : parseInt(raw, 10);

            case 'float':
            case 'number':
                return typeof raw === 'number' ? raw : Number(raw);

            case 'bool':
            case 'boolean':
            case 'Bool':
                return typeof raw === 'boolean' ? raw : raw === 'true';

            default:
                return raw;
        }
    }

    protected readonly isDropdownInput = isDropdownInput;
}
