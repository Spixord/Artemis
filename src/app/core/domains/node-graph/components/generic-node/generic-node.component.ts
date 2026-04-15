import { ChangeDetectionStrategy, Component, EventEmitter, inject, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  GraphNode,
  HeaderAction,
  IDomainConfig,
  InputValueChangeEvent,
  NodeInput,
  NodeOutput,
  SocketEvent,
} from '../../types/node-graph.types';
import { DomainRegistryService } from '../../services/domain-registry.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { tablerX } from '@ng-icons/tabler-icons';
import { lucideEye } from '@ng-icons/lucide';
import { DraggableNumberInputComponent } from './draggable-number-input/draggable-number-input.component';
import { getNumericBounds, getNumericStep, isIntegerInput, isNumericInput } from '../../utils/node-input.utils';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-generic-node',
  standalone: true,
  imports: [CommonModule, FormsModule, NgIcon, DraggableNumberInputComponent],
  viewProviders: [provideIcons({ tablerX, lucideEye })],
  templateUrl: './generic-node.component.html',
})
export class GenericNodeComponent {
  @Input() node!: GraphNode;
  @Input() isSelected = false;
  @Input() isConnecting = false;
  @Input() connectionStart: any = null;

  @Output() nodeSelect = new EventEmitter<number>();
  @Output() nodeDelete = new EventEmitter<number>();
  @Output() nodeDblClick = new EventEmitter<number>();
  @Output() socketMouseDown = new EventEmitter<SocketEvent>();
  @Output() socketMouseEnter = new EventEmitter<SocketEvent>();
  @Output() socketMouseLeave = new EventEmitter<SocketEvent>();
  @Output() socketMouseUp = new EventEmitter<SocketEvent>();
  @Output() inputValueChange = new EventEmitter<InputValueChangeEvent>();
  @Output() customAction = new EventEmitter<{ nodeId: number; actionId: string }>();

  private domainRegistryService = inject(DomainRegistryService);

  get domainConfig(): IDomainConfig | null {
    return this.domainRegistryService.getDomainConfig();
  }

  get headerActions(): HeaderAction[] {
    return this.domainConfig?.nodeRenderer?.getHeaderActions?.(this.node) || [];
  }

  get socketColorMap(): Map<string, string> {
    return this.domainRegistryService.getSocketColorMap();
  }

  get customHeader() {
    return this.domainConfig?.nodeRenderer?.renderNodeHeader?.(this.node);
  }

  get customBody() {
    return this.domainConfig?.nodeRenderer?.renderNodeBody?.(this.node);
  }

  get nodeClasses(): string {
    const base = 'bg-neutral-800 ring-1 ring-neutral-500 rounded-lg shadow-lg min-w-[200px] select-none font-thin';
    const custom = this.domainConfig?.nodeRenderer?.getNodeCSSClasses?.(this.node) || '';

    const state = {
      'ring-2 ring-neutral-300': this.isSelected,
      'ring-2 ring-yellow-500 shadow-yellow-500/50': this.isConnecting && this.canValidateConnection() === 'none',
      'ring-2 !ring-green-500 shadow-green-500/50': this.isConnecting && this.canValidateConnection() === 'valid',
      'ring-2 ring-red-500 shadow-red-500/50': this.isConnecting && this.canValidateConnection() === 'invalid',
    };

    return [
      base,
      custom,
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
    return this.node.inputs?.filter((i) => !['vector2', 'vector3', 'vector4'].includes(i.type)) || [];
  }

  getVectorInputs(): NodeInput[] {
    return this.node.inputs?.filter((i) => ['vector2', 'vector3', 'vector4'].includes(i.type)) || [];
  }

  private isVectorInput(input: NodeInput): boolean {
    return ['vector2', 'vector3', 'vector4'].includes(input.type);
  }

  isDropdownInput(input: NodeInput): boolean {
    return input.widget === 'select' || (input.options?.length ?? 0) > 0;
  }

  isNumericInput(input: NodeInput): boolean {
    return isNumericInput(input);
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

  getOrderedScalarInputs(): NodeInput[] {
    const inputs = this.node.inputs?.filter((i) => !this.isVectorInput(i)) || [];
    return [...inputs].sort((a, b) => Number(this.isDropdownInput(b)) - Number(this.isDropdownInput(a)));
  }

  getSocketColor(type: string): string {
    return this.socketColorMap.get(type) || '#6b7280';
  }

  canValidateConnection(): 'valid' | 'invalid' | 'none' {
    if (!this.isConnecting || !this.connectionStart) {
      return 'none';
    }
    return this.findCompatibleSocket() ? 'valid' : 'invalid';
  }

  private findCompatibleSocket(): NodeInput | NodeOutput | null {
    if (!this.connectionStart) {
      return null;
    }
    const targetSockets = this.connectionStart.type === 'output' ? this.node.inputs : this.node.outputs;
    return targetSockets.find((s) => this.connectionStart.socketType === s.type) || null;
  }

  onNodeClick(event: MouseEvent): void {
    event.stopPropagation();
    this.nodeSelect.emit(this.node.nodeId);
  }

  onNodeDblClick(event: MouseEvent): void {
    event.stopPropagation();
    this.nodeDblClick.emit(this.node.nodeId);
  }

  onDeleteClick(event: MouseEvent): void {
    event.stopPropagation();
    this.nodeDelete.emit(this.node.nodeId);
  }

  onHeaderActionClick(event: MouseEvent, actionId: string): void {
    event.stopPropagation();
    this.customAction.emit({ nodeId: this.node.nodeId, actionId });
  }

  onSelectValueChange(inputName: string, value: any, inputType: string): void {
    const parsed = this.parseInputValue(value, inputType);
    this.inputValueChange.emit({
      nodeId: this.node.nodeId,
      inputName,
      value: parsed,
      inputType,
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
    this.socketMouseDown.emit({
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

  onSocketMouseEnter(type: 'input' | 'output', socket: NodeInput | NodeOutput, event: MouseEvent): void {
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

  onInputValueChange(inputName: string, event: Event, inputType: string): void {
    const target = event.target as HTMLInputElement | null;
    if (!target) {
      return;
    }

    const value = this.parseInputValue(target.value, inputType);

    this.inputValueChange.emit({
      nodeId: this.node.nodeId,
      inputName,
      value,
      inputType,
    });
  }

  onDraggableValueChange(inputName: string, value: number, inputType: string): void {
    this.inputValueChange.emit({
      nodeId: this.node.nodeId,
      inputName,
      value,
      inputType,
    });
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
        return typeof raw === 'boolean' ? raw : raw === 'true';

      default:
        return raw;
    }
  }
}
