import { Injectable } from '@angular/core';
import { Command } from '@app/materialx/interfaces/materialx.types';
import * as THREE from 'three';

export class AddNodeCommand implements Command {
  constructor(
    private graphService: any,
    private nodeId: string,
    private nodeDefId: string,
    private position: { x: number; y: number },
    private name: string,
  ) {}

  execute(): void {
    this.graphService.addNode(this.nodeDefId, this.position, this.name);
  }

  undo(obj: THREE.Mesh): void {
    this.graphService.removeNode(obj, this.nodeId);
  }

  get description(): string {
    return `Add node: ${this.name}`;
  }
}

export class RemoveNodeCommand implements Command {
  private nodeData: any;
  private connectionData: any[] = [];

  constructor(
    private graphService: any,
    private nodeId: string,
  ) {
    // Store node data for undo
    this.nodeData = this.graphService.currentGraph.nodes.get(nodeId);

    // Store connections that will be removed
    this.graphService.currentGraph.connections.forEach((conn: any) => {
      if (conn.fromNodeId === nodeId || conn.toNodeId === nodeId) {
        this.connectionData.push(conn);
      }
    });
  }

  execute(obj: THREE.Mesh): void {
    this.graphService.removeNode(obj, this.nodeId);
  }

  undo(): void {
    // Restore node
    this.graphService.currentGraph.nodes.set(this.nodeId, this.nodeData);

    // Restore connections
    this.connectionData.forEach((conn) => {
      this.graphService.currentGraph.connections.set(conn.id, conn);
    });
  }

  get description(): string {
    return `Remove node: ${this.nodeData?.name || this.nodeId}`;
  }
}

@Injectable({
  providedIn: 'root',
})
export class CommandService {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private maxStackSize = 50;

  executeCommand(obj: THREE.Mesh, command: Command): void {
    command.execute(obj);

    this.undoStack.push(command);
    this.redoStack = []; // Clear redo stack when new command is executed

    // Limit stack size
    if (this.undoStack.length > this.maxStackSize) {
      this.undoStack.shift();
    }
  }

  undo(obj: THREE.Mesh): boolean {
    const command = this.undoStack.pop();
    if (command) {
      command.undo(obj);
      this.redoStack.push(command);
      return true;
    }
    return false;
  }

  redo(obj: THREE.Mesh): boolean {
    const command = this.redoStack.pop();
    if (command) {
      command.execute(obj);
      this.undoStack.push(command);
      return true;
    }
    return false;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  getUndoDescription(): string {
    const command = this.undoStack[this.undoStack.length - 1];
    return command ? command.description : '';
  }

  getRedoDescription(): string {
    const command = this.redoStack[this.redoStack.length - 1];
    return command ? command.description : '';
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
