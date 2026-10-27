import {
    ChangeDetectionStrategy,
    Component,
    ComponentRef,
    computed,
    effect,
    EventEmitter,
    inject,
    input,
    OnDestroy,
    output,
    signal,
    ViewChild,
    ViewContainerRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Node, SocketEvent } from '../../types/node-graph.types';
import { DomainRegistryService } from '../../services/domain-registry.service';
import { GenericNodeComponent } from '@core/domains/node-graph/components/generic-node/generic-node.component';
import { Subscription } from 'rxjs';

type NodeComponentContract = {
    // Inputs
    node: Node;
    isSelected: boolean;
    isConnecting: boolean;
    connectionStart: any | null;

    nodeSelect: EventEmitter<number>;
    nodeDelete: EventEmitter<number>;
    nodeDblClick: EventEmitter<number>;
    socketMouseDown: EventEmitter<SocketEvent>;
    socketMouseEnter: EventEmitter<SocketEvent>;
    socketMouseLeave: EventEmitter<SocketEvent>;
    socketMouseUp: EventEmitter<SocketEvent>;
    inputValueChange: EventEmitter<{
        nodeId: string;
        inputName: string;
        value: any;
        inputType: string;
    }>;
    customAction: EventEmitter<{ nodeId: string; actionId: string }>;

    // Index signature for dynamic access
    [key: string]: any;
};

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-node-wrapper',
    standalone: true,
    imports: [CommonModule],
    templateUrl: './node-wrapper.component.html',
    styleUrl: './node-wrapper.component.css',
    host: {
        '[class.node-wrapper--selected]': 'isSelected()',
    },
})
export class NodeWrapperComponent implements OnDestroy {
    readonly node = input.required<Node>();
    readonly isSelected = input(false);
    readonly isConnecting = input(false);
    readonly connectionStart = input<any | null>(null);

    readonly nodeSelect = output<number>();
    readonly nodeDelete = output<number>();
    readonly nodeDblClick = output<number>();
    readonly socketMouseDown = output<SocketEvent>();
    readonly socketMouseEnter = output<SocketEvent>();
    readonly socketMouseLeave = output<SocketEvent>();
    readonly socketMouseUp = output<SocketEvent>();
    readonly inputValueChange = output<{
        nodeId: string;
        inputName: string;
        value: any;
        inputType: string;
    }>();
    readonly customAction = output<{ nodeId: string; actionId: string }>();

    @ViewChild('nodeContainer', { read: ViewContainerRef, static: true })
    private nodeContainer!: ViewContainerRef;

    private readonly domainRegistryService = inject(DomainRegistryService);
    private readonly componentRef = signal<ComponentRef<NodeComponentContract> | null>(null);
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
    ] as const;

    readonly componentType = computed(() => {
        const config = this.domainRegistryService.getDomainConfig();
        if (config?.nodeRenderer?.getNodeComponent) {
            try {
                return config.nodeRenderer.getNodeComponent(this.node().category) || GenericNodeComponent;
            } catch (e) {
                console.warn('Failed to get custom node component, falling back to generic', e);
            }
        }
        return GenericNodeComponent;
    });

    constructor() {
        effect(() => {
            const type = this.componentType();
            const ref = this.componentRef();

            if (ref && ref.componentType !== type) {
                this.clearComponent();
            }

            if (!this.componentRef()) {
                this.createNodeComponent();
            }
        });

        effect(() => {
            const ref = this.componentRef();
            if (!ref) {
                return;
            }

            ref.setInput('node', this.node());
            ref.setInput('isSelected', this.isSelected());
            ref.setInput('isConnecting', this.isConnecting());
            ref.setInput('connectionStart', this.connectionStart());

            ref.changeDetectorRef.markForCheck();
        });
    }

    private createNodeComponent(): void {
        this.clearComponent();

        const ref = this.nodeContainer.createComponent(this.componentType());
        const inst = ref.instance as NodeComponentContract;

        this.componentRef.set(ref as ComponentRef<NodeComponentContract>);

        ref.setInput('node', this.node());
        ref.setInput('isSelected', this.isSelected());
        ref.setInput('isConnecting', this.isConnecting());
        ref.setInput('connectionStart', this.connectionStart());

        this.PROXY_OUTPUTS.forEach((outName) => {
            const source = inst[outName] as { subscribe?: (fn: (v: any) => void) => Subscription } | undefined;
            const target = (this as any)[outName] as { emit: (v: any) => void } | undefined;

            if (source?.subscribe && target) {
                this.subs.push(source.subscribe((v: any) => target.emit(v)));
            }
        });

        ref.changeDetectorRef.detectChanges();
    }

    private clearComponent(): void {
        this.subs.forEach((s) => s.unsubscribe());
        this.subs = [];

        const ref = this.componentRef();
        if (ref) {
            ref.destroy();
        }

        this.componentRef.set(null);
        this.nodeContainer?.clear();
    }

    ngOnDestroy(): void {
        this.clearComponent();
    }
}
