import {
  Component,
  ComponentRef,
  EventEmitter,
  inject,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  ViewContainerRef
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { GraphNode, SocketEvent } from '../../types/node-graph.types';
import { DomainRegistryService } from '../../services/domain-registry.service';
import { GenericNodeComponent } from '@core/domains/node-graph/components/generic-node/generic-node.component';
import { Subscription } from 'rxjs';

/**
 * Universal node wrapper that renders domain-specific or generic node components
 * Handles component instantiation and event propagation
 */
@Component({
  selector: 'app-node-wrapper',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './node-wrapper.component.html',
})
export class NodeWrapperComponent implements OnInit, OnChanges, OnDestroy {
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
  @Output() inputValueChange = new EventEmitter<{
    nodeId: string;
    inputName: string;
    value: any;
    inputType: string;
  }>();
  @Output() customAction = new EventEmitter<{
    nodeId: string;
    actionId: string;
  }>();

  @ViewChild('nodeContainer', { read: ViewContainerRef, static: true })
  private nodeContainer!: ViewContainerRef;

  private domainRegistry = inject(DomainRegistryService);
  private componentRef?: ComponentRef<any>;

  // subscriptions for proxied outputs
  private subs: Subscription[] = [];

  private readonly PROXY_OUTPUTS = [
    'nodeSelect',
    'nodeDelete',
    'socketMouseDown',
    'socketMouseEnter',
    'socketMouseLeave',
    'socketMouseUp',
    'inputValueChange',
    'customAction',
  ];

  ngOnInit(): void {
    this.createNodeComponent();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.componentRef) {
      return;
    }

    const inst = this.componentRef.instance;

    if (changes['node']) {
      inst.node = this.node;
    }
    if (changes['isSelected']) {
      inst.isSelected = this.isSelected;
    }
    if (changes['isConnecting']) {
      inst.isConnecting = this.isConnecting;
    }
    if (changes['connectionStart']) {
      inst.connectionStart = this.connectionStart;
    }

    // ensure child change detection runs
    this.componentRef.changeDetectorRef.detectChanges();
    this.componentRef.changeDetectorRef.markForCheck();
  }

  private createNodeComponent(): void {
    // clear any old component + subs
    this.clearComponent();

    const ComponentClass = this.getNodeComponentClass();

    // create within the template's container so DOM children are inside the wrapper host
    this.componentRef = this.nodeContainer.createComponent(ComponentClass);

    this.bindComponentInputsAndOutputs();

    // force immediate render so DOM
    this.componentRef.changeDetectorRef.detectChanges();
  }

  private getNodeComponentClass(): any {
    const config = this.domainRegistry.getDomainConfig();

    // Try to get domain-specific component
    if (config?.nodeRenderer?.getNodeComponent) {
      try {
        const customComponent = config.nodeRenderer.getNodeComponent(this.node.category);
        if (customComponent) {
          return customComponent;
        }
      } catch (error) {
        console.warn('Failed to get custom node component, falling back to generic', error);
      }
    }

    return GenericNodeComponent;
  }

  private bindComponentInputsAndOutputs(): void {
    if (!this.componentRef) {
      return;
    }
    const inst = this.componentRef.instance;

    // inputs
    inst.node = this.node;
    inst.isSelected = this.isSelected;
    inst.isConnecting = this.isConnecting;
    inst.connectionStart = this.connectionStart;

    // proxy explicit outputs if they exist on the instance
    this.PROXY_OUTPUTS.forEach((outName) => {
      const source = inst[outName] as EventEmitter<any> | undefined;
      const target = (this as any)[outName] as EventEmitter<any> | undefined;
      if (source && target && source.subscribe) {
        const s = source.subscribe((v: any) => target.emit(v));
        this.subs.push(s);
      }
    });

    this.componentRef.changeDetectorRef.markForCheck();
  }

  private clearComponent(): void {
    if (this.componentRef) {
      try {
        this.componentRef.destroy();
      } catch {
        /* empty */
      }
      this.componentRef = undefined;
    }
    this.subs.forEach((s) => s.unsubscribe());
    this.subs = [];
    if (this.nodeContainer) {
      this.nodeContainer.clear();
    }
  }

  ngOnDestroy(): void {
    this.clearComponent();
  }
}
