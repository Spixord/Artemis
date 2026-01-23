import { Component, EventEmitter, inject, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  GraphNode,
  IDomainConfig,
  InputValueChangeEvent,
  NodeInput,
  NodeOutput,
  SocketEvent,
} from '../../types/node-graph.types';
import { DomainRegistryService } from '../../services/domain-registry.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { tablerX } from '@ng-icons/tabler-icons';

@Component({
  selector: 'app-generic-node',
  standalone: true,
  imports: [CommonModule, FormsModule, NgIcon],
  viewProviders: [provideIcons({ tablerX })],
  templateUrl: './generic-node.component.html',
})
export class GenericNodeComponent {
  @Input() node!: GraphNode;
  @Input() isSelected = false;
  @Input() isConnecting = false;
  @Input() connectionStart: any = null;

  @Output() nodeSelect = new EventEmitter<string>();
  @Output() nodeDelete = new EventEmitter<string>();
  @Output() socketMouseDown = new EventEmitter<SocketEvent>();
  @Output() socketMouseEnter = new EventEmitter<SocketEvent>();
  @Output() socketMouseLeave = new EventEmitter<SocketEvent>();
  @Output() socketMouseUp = new EventEmitter<SocketEvent>();
  @Output() inputValueChange = new EventEmitter<InputValueChangeEvent>();
  @Output() customAction = new EventEmitter<{
    nodeId: string;
    actionId: string;
  }>();

  private domainRegistryService = inject(DomainRegistryService);

  get domainConfig(): IDomainConfig | null {
    return this.domainRegistryService.getDomainConfig();
  }

  get headerActions() {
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
    const base =
      'ring-1 ring-neutral-500 backdrop-blur-xs rounded-lg shadow-lg min-w-[200px] select-none font-thin';
    const custom =
      this.domainConfig?.nodeRenderer?.getNodeCSSClasses?.(this.node) || '';

    const state = {
      'ring-2 ring-purple-500': this.isSelected,
      'ring-2 ring-yellow-500 shadow-yellow-500/50':
        this.isConnecting && this.canValidateConnection() === 'none',
      'ring-2 !ring-green-500 shadow-green-500/50':
        this.isConnecting && this.canValidateConnection() === 'valid',
      'ring-2 ring-red-500 shadow-red-500/50':
        this.isConnecting && this.canValidateConnection() === 'invalid',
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
    return (
      this.node.inputs?.filter(
        (input) => !['vector2', 'vector3', 'vector4'].includes(input.type),
      ) || []
    );
  }

  getVectorInputs(): NodeInput[] {
    return (
      this.node.inputs?.filter((input) =>
        ['vector2', 'vector3', 'vector4'].includes(input.type),
      ) || []
    );
  }

  getSocketColor(type: string): string {
    return this.socketColorMap.get(type) || '#6b7280';
  }

  getInputControlComponent(input: NodeInput): any {
    const renderers = this.domainRegistryService.getInputControlRenderers();
    const renderer = renderers.get(input.type);
    return renderer?.getComponent() || null;
  }

  canValidateConnection(): 'valid' | 'invalid' | 'none' {
    if (!this.isConnecting || !this.connectionStart) return 'none';
    const compatibleSocket = this.findCompatibleSocket();
    return compatibleSocket ? 'valid' : 'invalid';
  }

  private findCompatibleSocket(): NodeInput | NodeOutput | null {
    if (!this.connectionStart) return null;

    const targetSockets =
      this.connectionStart.type === 'output'
        ? this.node.inputs
        : this.node.outputs;

    return (
      targetSockets.find((socket) => {
        // Basic type compatibility - can be overridden by domain
        return this.connectionStart.socketType === socket.type;
      }) || null
    );
  }

  onNodeClick(event: MouseEvent): void {
    event.stopPropagation();
    this.nodeSelect.emit(this.node.id);
  }

  onDeleteClick(event: MouseEvent): void {
    event.stopPropagation();
    this.nodeDelete.emit(this.node.id);
  }

  onHeaderActionClick(event: MouseEvent, actionId: string): void {
    event.stopPropagation();
    this.customAction.emit({ nodeId: this.node.id, actionId });
  }

  onSocketMouseDown(
    type: 'input' | 'output',
    socket: NodeInput | NodeOutput,
    event: MouseEvent,
  ): void {
    event.stopPropagation();
    event.preventDefault();

    // Handle disconnect for connected inputs
    if (
      type === 'input' &&
      (socket as NodeInput).connected &&
      (socket as NodeInput).connectionId
    ) {
      this.socketMouseDown.emit({
        nodeId: this.node.id,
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
      nodeId: this.node.id,
      socketId: socket.id,
      socketType: socket.type,
      type,
      event,
      socketPos,
    });
  }

  onSocketMouseEnter(
    type: 'input' | 'output',
    socket: NodeInput | NodeOutput,
    event: MouseEvent,
  ): void {
    const socketRect = (event.target as HTMLElement).getBoundingClientRect();
    this.socketMouseEnter.emit({
      nodeId: this.node.id,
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

  onSocketMouseLeave(
    type: 'input' | 'output',
    socket: NodeInput | NodeOutput,
    event: MouseEvent,
  ): void {
    this.socketMouseLeave.emit({
      nodeId: this.node.id,
      socketId: socket.id,
      socketType: socket.type,
      type,
      event,
    });
  }

  onSocketMouseUp(
    type: 'input' | 'output',
    socket: NodeInput | NodeOutput,
    event: MouseEvent,
  ): void {
    event.stopPropagation();
    const socketRect = (event.target as HTMLElement).getBoundingClientRect();
    this.socketMouseUp.emit({
      nodeId: this.node.id,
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
    this.inputValueChange.emit({
      nodeId: this.node.id,
      inputName,
      value,
      inputType,
    });
  }
}
