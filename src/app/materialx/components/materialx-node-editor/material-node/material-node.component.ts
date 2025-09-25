// material-node.component.ts
import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { GraphNode } from '@app/materialx/interfaces/materialx.types';
import { ColorInputComponent } from '@app/materialx/components/materialx-node-editor/material-node/color-input/color-input.component';
import { VectorInputComponent } from '@app/materialx/components/materialx-node-editor/material-node/vector-input/vector-input.component';
import { DraggableNumberInputComponent } from '@app/materialx/components/materialx-node-editor/material-node/draggable-number-input/draggable-number-input.component';
import { GraphModelService } from '@app/materialx/services/graph-model.service';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { MaterialXUniformService } from '@app/materialx/services/materialx-uniforms.service';
import { tablerFileUpload, tablerX } from '@ng-icons/tabler-icons';

interface SocketEvent {
  nodeId: string;
  socketId: string;
  socketType: string;
  type: 'input' | 'output' | 'disconnect';
  event: MouseEvent;
  socketPos?: { x: number; y: number };
  connectionId?: string;
}

interface InputValueChangeEvent {
  nodeId: string;
  inputName: string;
  value: any;
  inputType: string;
  updateType: string;
}

@Component({
  selector: 'app-material-node',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ColorInputComponent,
    VectorInputComponent,
    DraggableNumberInputComponent,
    NgIcon,
  ],
  viewProviders: [
    provideIcons({
      tablerFileUpload,
      tablerX,
    }),
  ],
  templateUrl: 'material-node.component.html',
  styles: [
    `
      :host {
        display: block;
        user-select: none;
      }
    `,
  ],
})
export class MaterialNodeComponent {
  private vectorTypes = ['vector2', 'vector3', 'vector4'];

  @Input() node!: GraphNode;
  @Input() isSelected = false;
  @Input() isConnecting = false;
  @Input() connectionStart: any = null;
  @Input() isAssignedToGeometry = false;

  @Output() nodeSelect = new EventEmitter<string>();
  @Output() nodeDelete = new EventEmitter<string>();
  @Output() socketMouseDown = new EventEmitter<SocketEvent>();
  @Output() socketMouseEnter = new EventEmitter<SocketEvent>();
  @Output() socketMouseLeave = new EventEmitter<SocketEvent>();
  @Output() inputValueChange = new EventEmitter<InputValueChangeEvent>();
  @Output() socketMouseUp = new EventEmitter<SocketEvent>();
  @Output() materialToggle = new EventEmitter<{
    nodeId: string;
    activate: boolean;
  }>();

  private readonly graphModelService = inject(GraphModelService);
  private readonly materialXUniformService = inject(MaterialXUniformService);

  get isMaterialAssigned(): boolean {
    return this.isAssignedToGeometry;
  }

  get isMaterial(): boolean {
    return this.node.category === 'Material';
  }

  onMaterialToggle(event: MouseEvent): void {
    event.stopPropagation();
    this.materialToggle.emit({
      nodeId: this.node.id,
      activate: !this.isMaterialAssigned,
    });
  }

  public step(row: any): number {
    const uimax = Number(row?.input?.attributes?.uimax || 0);
    const uisoftmax = Number(row?.input?.attributes?.uisoftmax || 0);

    if (uimax || uisoftmax) {
      return uimax > 1 || uisoftmax > 1 ? 0.01 : 0.001;
    }
    return 0.001;
  }

  get connectionValidation(): 'valid' | 'invalid' | 'none' {
    if (!this.isConnecting || !this.connectionStart) return 'none';

    const compatibleSocket = this.findCompatibleSocket();
    return compatibleSocket ? 'valid' : 'invalid';
  }

  onFileClear(
    inputName: string,
    inputType: string,
    fileInput: HTMLInputElement,
  ): void {
    fileInput.value = '';
    this.inputValueChange.emit({
      nodeId: this.node.id,
      inputName,
      value: '',
      inputType,
      updateType: 'direct',
    });
  }

  private findCompatibleSocket(): any {
    if (!this.connectionStart) return null;

    const targetSockets =
      this.connectionStart.type === 'output'
        ? this.node.inputs
        : this.node.outputs;

    return targetSockets.find((socket) => {
      return this.graphModelService.canConnect(
        this.connectionStart.type === 'output'
          ? this.connectionStart.nodeId
          : this.node.id,
        this.connectionStart.type === 'output'
          ? this.connectionStart.socketId
          : socket.id,
        this.connectionStart.type === 'output'
          ? this.node.id
          : this.connectionStart.nodeId,
        this.connectionStart.type === 'output'
          ? socket.id
          : this.connectionStart.socketId,
      );
    });
  }

  public formatName(str: string): string {
    return str
      .replace(/^ND_/, '') // strip leading ND_
      .replace(/_/g, ' ') // replace underscores with spaces
      .replace(/\b\w/g, (c) => c.toUpperCase()); // capitalize each word
  }

  getSocketRows(): Array<{ input?: any; output?: any }> {
    const maxLength = Math.max(
      this.node.inputs.length,
      this.node.outputs.length,
    );
    const rows: Array<{ input?: any; output?: any }> = [];

    for (let i = 0; i < maxLength; i++) {
      rows.push({
        input: this.node.inputs[i] || null,
        output: this.node.outputs[i] || null,
      });
    }

    return rows;
  }

  getScalarSocketRows() {
    return this.getSocketRows().filter(
      (row) => !row.input || !this.vectorTypes.includes(row.input.type),
    );
  }

  getVectorSocketRows() {
    return this.getSocketRows().filter(
      (row) => row.input && this.vectorTypes.includes(row.input.type),
    );
  }

  getSocketColor(type: string): string {
    const colors: Record<string, string> = {
      // Scalars
      boolean: '#FC7753',
      integer: '#689F38',
      float: '#A0A0A0',

      // Colors
      color3: '#FFC107',
      color4: '#FF9800',

      // Vectors
      vector2: '#42A5F5',
      vector3: '#1976D2',
      vector4: '#3F51B5',

      // Matrices
      matrix33: '#7B1FA2',
      matrix44: '#4A148C',

      // Strings
      string: '#00ACC1',
      filename: '#0097A7',

      // Shaders
      BSDF: '#E91E63',
      EDF: '#FF5722',
      surfaceshader: '#4CAF50',
      material: '#F44336',
    };

    return colors[type] || '#6b7280';
  }

  onSocketMouseUp(
    type: 'input' | 'output',
    socket: any,
    event: MouseEvent,
  ): void {
    event.stopPropagation();

    const socketRect = (event.target as HTMLElement).getBoundingClientRect();
    const socketPos = {
      x: socketRect.left + socketRect.width / 2,
      y: socketRect.top + socketRect.height / 2,
    };

    this.socketMouseUp.emit({
      nodeId: this.node.id,
      socketId: socket.id,
      socketType: socket.type,
      type,
      event,
      socketPos,
    });
  }

  onNodeClick(event: MouseEvent): void {
    event.stopPropagation();
    this.nodeSelect.emit(this.node.id);
  }

  onDeleteClick(event: MouseEvent): void {
    event.stopPropagation();
    this.nodeDelete.emit(this.node.id);
  }

  onSocketMouseDown(
    type: 'input' | 'output',
    socket: any,
    event: MouseEvent,
  ): void {
    event.stopPropagation();
    event.preventDefault();

    // If this is a connected input socket, disconnect it first
    if (type === 'input' && socket.connected && socket.connectionId) {
      // Emit disconnect event
      this.socketMouseDown.emit({
        nodeId: this.node.id,
        socketId: socket.id,
        socketType: socket.type,
        type: 'disconnect',
        event,
        connectionId: socket.connectionId,
      } as any);
      return;
    }

    // Get socket world position
    const nodeElement = (event.target as Element).closest(
      'app-material-node',
    ) as HTMLElement;
    const socketElement = event.target as HTMLElement;
    const socketRect = socketElement.getBoundingClientRect();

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
    socket: any,
    event: MouseEvent,
  ): void {
    const socketRect = (event.target as HTMLElement).getBoundingClientRect();
    const socketPos = {
      x: socketRect.left + socketRect.width / 2,
      y: socketRect.top + socketRect.height / 2,
    };

    this.socketMouseEnter.emit({
      nodeId: this.node.id,
      socketId: socket.id,
      socketType: socket.type,
      type,
      event,
      socketPos,
    });
  }

  onSocketMouseLeave(
    type: 'input' | 'output',
    socket: any,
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

  getFileAcceptTypes(): string {
    return '.jpg,.jpeg,.png,.tiff,.tif,.exr,.hdr,.bmp,.tga,.psd,.gif,.webp';
  }

  getFileName(filePath: string): string {
    return filePath
      ? filePath.split('/').pop() || filePath.split('\\').pop() || filePath
      : '';
  }

  onFileChange(inputName: string, event: Event, inputType: string): void {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];

    if (file) {
      const value = file.name;
      this.materialXUniformService.storeUploadedFile(value, file);

      this.inputValueChange.emit({
        nodeId: this.node.id,
        inputName,
        value,
        inputType,
        updateType: 'direct',
      });
    }
  }

  onInputValueChange(
    inputName: string,
    value: number[] | string | number | boolean,
    inputType: string,
  ): void;
  onInputValueChange(inputName: string, event: Event, inputType: string): void;
  onInputValueChange(inputName: string, arg: any, inputType: string): void {
    let value: any;

    if (arg instanceof Event) {
      const target = arg.target as HTMLInputElement;
      switch (inputType) {
        case 'float':
          value = parseFloat(target.value) || 0;
          break;
        case 'integer':
          value = parseInt(target.value) || 0;
          break;
        case 'boolean':
          value = target.checked;
          break;
        default:
          value = target.value;
      }
    } else {
      value = arg; // Directly use the emitted value from custom inputs
    }

    this.inputValueChange.emit({
      nodeId: this.node.id,
      inputName,
      value,
      inputType,
      updateType: 'direct',
    });
  }

  onEnumChange(
    inputName: string,
    selectedValue: string,
    inputType: string,
    options: string[],
  ): void {
    const uniformValue = options.findIndex(
      (opt) => opt.trim() === selectedValue,
    );
    const complexValue = {
      uniformValue,
      xmlValue: selectedValue,
    };

    this.inputValueChange.emit({
      nodeId: this.node.id,
      inputName,
      value: complexValue,
      inputType,
      updateType: 'direct',
    });
  }

  protected readonly Number = Number;
}
