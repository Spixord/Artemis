import {
    ChangeDetectionStrategy,
    Component,
    EventEmitter,
    inject,
    Input,
    OnDestroy,
    OnInit,
    Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Node, NodeInput, NodeOutput, SocketEvent } from '@core/domains/node-graph/types/node-graph.types';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { GraphModelService } from '@core/domains/materialx/services/graph-model.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { tablerFileUpload, tablerX } from '@ng-icons/tabler-icons';
import { DraggableNumberInputComponent } from '@core/domains/node-graph/components/generic-node/draggable-number-input/draggable-number-input.component';
import { ColorInputComponent } from './color-input/color-input.component';
import { VectorInputComponent } from './vector-input/vector-input.component';
import { getNumericBounds, getNumericStep, isIntegerInput } from '@core/domains/node-graph/utils/node-input.utils';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-shader-node',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        NgIcon,
        DraggableNumberInputComponent,
        ColorInputComponent,
        VectorInputComponent,
    ],
    viewProviders: [provideIcons({ tablerX, tablerFileUpload })],
    templateUrl: './shader-node.component.html',
})
export class ShaderNodeComponent implements OnInit, OnDestroy {
    @Input() node!: Node;
    @Input() isSelected = false;
    @Input() isConnecting = false;
    @Input() connectionStart: any = null;

    @Output() nodeSelect = new EventEmitter<number>();
    @Output() nodeDelete = new EventEmitter<number>();
    @Output() socketMouseDown = new EventEmitter<SocketEvent>();
    @Output() socketMouseEnter = new EventEmitter<SocketEvent>();
    @Output() socketMouseLeave = new EventEmitter<SocketEvent>();
    @Output() socketMouseUp = new EventEmitter<SocketEvent>();
    @Output() inputValueChange = new EventEmitter<{
        nodeId: number;
        inputName: string;
        value: any;
        inputType: string;
    }>();
    @Output() customAction = new EventEmitter<{
        nodeId: number;
        actionId: string;
    }>();

    private domainRegistry = inject(DomainRegistryService);
    private graphModelService = inject(GraphModelService);

    isMaterialAssigned = false;

    ngOnInit(): void {
        this.updateMaterialAssignmentStatus();
    }

    ngOnDestroy(): void {}

    private updateMaterialAssignmentStatus(): void {
        this.isMaterialAssigned = this.graphModelService.isNodeAssignedToGeometry(this.node.nodeId);
    }

    get socketColorMap(): Map<string, string> {
        return this.domainRegistry.getSocketColorMap();
    }

    get nodeClasses(): string {
        const base =
            'ring-1 ring-neutral-500 backdrop-blur-xs rounded-lg shadow-lg min-w-[200px] select-none font-thin';

        const state = {
            'ring-2 ring-purple-500': this.isSelected,
            'ring-2 ring-yellow-500 shadow-yellow-500/50': this.isConnecting && this.canValidateConnection() === 'none',
            'ring-2 !ring-green-500 shadow-green-500/50': this.isConnecting && this.canValidateConnection() === 'valid',
            'ring-2 ring-red-500 shadow-red-500/50': this.isConnecting && this.canValidateConnection() === 'invalid',
        };

        return [
            base,
            Object.keys(state)
                .filter((k) => state[k as keyof typeof state])
                .join(' '),
        ].join(' ');
    }

    formatName(str: string): string {
        return str
            .replace(/^ND_/, '')
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());
    }

    getScalarInputs(): NodeInput[] {
        return this.node.inputs?.filter((input) => !['vector2', 'vector3', 'vector4'].includes(input.type)) || [];
    }

    getVectorInputs(): NodeInput[] {
        return this.node.inputs?.filter((input) => ['vector2', 'vector3', 'vector4'].includes(input.type)) || [];
    }

    getSocketColor(type: string): string {
        return this.socketColorMap.get(type) || '#6b7280';
    }

    canValidateConnection(): 'valid' | 'invalid' | 'none' {
        if (!this.isConnecting || !this.connectionStart) {
            return 'none';
        }
        const compatibleSocket = this.findCompatibleSocket();
        return compatibleSocket ? 'valid' : 'invalid';
    }

    private findCompatibleSocket(): NodeInput | NodeOutput | null {
        if (!this.connectionStart) {
            return null;
        }

        const targetSockets = this.connectionStart.type === 'output' ? this.node.inputs : this.node.outputs;

        return (
            targetSockets.find((socket) => {
                return this.connectionStart.socketType === socket.type;
            }) || null
        );
    }

    onNodeClick(event: MouseEvent): void {
        event.stopPropagation();
        this.nodeSelect.emit(this.node.nodeId);
    }

    onDeleteClick(event: MouseEvent): void {
        event.stopPropagation();
        this.nodeDelete.emit(this.node.nodeId);
    }

    onMaterialToggle(event: MouseEvent): void {
        event.stopPropagation();
        this.customAction.emit({
            nodeId: this.node.nodeId,
            actionId: 'toggle-material',
        });
    }

    onSocketMouseDown(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
        event.stopPropagation();
        event.preventDefault();

        if (type === 'input' && (socket as NodeInput).connected && (socket as NodeInput).connectionId) {
            this.socketMouseDown.emit({
                nodeId: this.node.nodeId,
                socketId: socket.id,
                socketType: socket.type,
                type: 'disconnect',
                event,
                connectionId: (socket as NodeInput).connectionId,
            });
            return;
        }

        const socketRect = (event.target as HTMLElement).getBoundingClientRect();
        const socketPos = {
            x: socketRect.left + socketRect.width / 2,
            y: socketRect.top + socketRect.height / 2,
        };

        this.socketMouseDown.emit({
            nodeId: this.node.nodeId,
            socketId: socket.id,
            socketType: socket.type,
            type,
            event,
            socketPos,
        });
    }

    onSocketMouseEnter(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
        event.stopPropagation();

        const socketRect = (event.target as HTMLElement).getBoundingClientRect();
        this.socketMouseEnter.emit({
            nodeId: this.node.nodeId,
            socketId: socket.id,
            socketType: socket.type,
            type,
            event,
            socketPos: {
                x: socketRect.left + socketRect.width / 2,
                y: socketRect.top + socketRect.height / 2,
            },
        });
    }

    onSocketMouseLeave(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
        event.stopPropagation();

        this.socketMouseLeave.emit({
            nodeId: this.node.nodeId,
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
            nodeId: this.node.nodeId,
            socketId: socket.id,
            socketType: socket.type,
            type,
            event,
            socketPos: {
                x: socketRect.left + socketRect.width / 2,
                y: socketRect.top + socketRect.height / 2,
            },
        });
    }

    onInputValueChange(inputName: string, value: any, inputType: string): void {
        // Extract actual value from event if it's a change event
        let actualValue = value;
        if (value instanceof Event) {
            const target = value.target as HTMLInputElement;
            actualValue = target.type === 'checkbox' ? target.checked : target.value;
            if (inputType === 'float' || inputType === 'integer') {
                actualValue = parseFloat(actualValue);
            }
        }

        // CRITICAL: Emit with proper structure
        this.inputValueChange.emit({
            nodeId: this.node.nodeId,
            inputName,
            value: actualValue,
            inputType,
        });
    }

    onFileChange(inputName: string, event: Event, inputType: string): void {
        const target = event.target as HTMLInputElement;
        const file = target.files?.[0];
        if (file) {
            const fileName = file.name;
            this.inputValueChange.emit({
                nodeId: this.node.nodeId,
                inputName,
                value: fileName,
                inputType,
            });
        }
    }

    onFileClear(inputName: string, inputType: string, fileInput: HTMLInputElement): void {
        fileInput.value = '';
        this.inputValueChange.emit({
            nodeId: this.node.nodeId,
            inputName,
            value: '',
            inputType,
        });
    }

    onEnumChange(inputName: string, value: string, inputType: string, options: string[]): void {
        this.inputValueChange.emit({
            nodeId: this.node.nodeId,
            inputName,
            value,
            inputType,
        });
    }

    getFileName(path: string): string {
        return path.split('/').pop() || path;
    }

    getFileAcceptTypes(): string {
        return '.jpg,.jpeg,.png,.exr,.hdr,.tga';
    }

    isIntegerInput(input: NodeInput): boolean {
        return isIntegerInput(input);
    }

    getNumericStep(input: NodeInput): number {
        return getNumericStep(input);
    }

    getNumericBounds(input: NodeInput) {
        return getNumericBounds(input);
    }
}
