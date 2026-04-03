import {
  ChangeDetectionStrategy,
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
  ViewContainerRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { GraphNode, SocketEvent } from '../../types/node-graph.types';
import { DomainRegistryService } from '../../services/domain-registry.service';
import { GenericNodeComponent } from '@core/domains/node-graph/components/generic-node/generic-node.component';
import { Subscription } from 'rxjs';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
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

  @Output() nodeSelect = new EventEmitter<number>();
  @Output() nodeDelete = new EventEmitter<number>();
  @Output() nodeDblClick = new EventEmitter<number>();
  @Output() socketMouseDown = new EventEmitter<SocketEvent>();
  @Output() socketMouseEnter = new EventEmitter<SocketEvent>();
  @Output() socketMouseLeave = new EventEmitter<SocketEvent>();
  @Output() socketMouseUp = new EventEmitter<SocketEvent>();
  @Output() inputValueChange = new EventEmitter<{ nodeId: string; inputName: string; value: any; inputType: string }>();
  @Output() customAction = new EventEmitter<{ nodeId: string; actionId: string }>();

  @ViewChild('nodeContainer', { read: ViewContainerRef, static: true })
  private nodeContainer!: ViewContainerRef;

  private domainRegistryService = inject(DomainRegistryService);
  private componentRef?: ComponentRef<any>;
  private subs: Subscription[] = [];

  private readonly PROXY_OUTPUTS = [
    'nodeSelect',
    'nodeDelete',
    'nodeDblClick',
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

    this.componentRef.changeDetectorRef.detectChanges();
    this.componentRef.changeDetectorRef.markForCheck();
  }

  private createNodeComponent(): void {
    this.clearComponent();
    const ComponentClass = this.getNodeComponentClass();
    this.componentRef = this.nodeContainer.createComponent(ComponentClass);
    this.bindComponentInputsAndOutputs();
    this.componentRef.changeDetectorRef.detectChanges();
  }

  private getNodeComponentClass(): any {
    const config = this.domainRegistryService.getDomainConfig();
    if (config?.nodeRenderer?.getNodeComponent) {
      try {
        const custom = config.nodeRenderer.getNodeComponent(this.node.category);
        if (custom) {
          return custom;
        }
      } catch (e) {
        console.warn('Failed to get custom node component, falling back to generic', e);
      }
    }
    return GenericNodeComponent;
  }

  private bindComponentInputsAndOutputs(): void {
    if (!this.componentRef) {
      return;
    }
    const inst = this.componentRef.instance;

    inst.node = this.node;
    inst.isSelected = this.isSelected;
    inst.isConnecting = this.isConnecting;
    inst.connectionStart = this.connectionStart;

    this.PROXY_OUTPUTS.forEach((outName) => {
      const source = inst[outName] as EventEmitter<any> | undefined;
      const target = (this as any)[outName] as EventEmitter<any> | undefined;
      if (source?.subscribe && target) {
        this.subs.push(source.subscribe((v: any) => target.emit(v)));
      }
    });

    this.componentRef.changeDetectorRef.markForCheck();
  }

  private clearComponent(): void {
    try {
      this.componentRef?.destroy();
    } catch {
      /* empty */
    }
    this.componentRef = undefined;
    this.subs.forEach((s) => s.unsubscribe());
    this.subs = [];
    this.nodeContainer?.clear();
  }

  ngOnDestroy(): void {
    this.clearComponent();
  }
}
