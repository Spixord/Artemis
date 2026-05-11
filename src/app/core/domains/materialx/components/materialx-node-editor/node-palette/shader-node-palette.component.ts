import {
  Component,
  EventEmitter,
  inject,
  Input,
  OnInit,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CategoryState,
  NodeDefinition,
} from '@core/domains/node-graph/types/node-graph.types';
import { NodePaletteService } from '@core/domains/materialx/services/node-palette.service';

@Component({
  selector: 'app-shader-node-palette',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './shader-node-palette.component.html',
})
export class ShaderNodePaletteComponent implements OnInit {
  @Input() searchQuery = '';
  @Output() searchChange = new EventEmitter<string>();
  @Output() nodeDragStart = new EventEmitter<any>();

  categories: CategoryState[] = [];

  private nodePaletteService = inject(NodePaletteService);

  ngOnInit(): void {
    if (!this.nodePaletteService.nodeDefs.length) {
      this.nodePaletteService.initializeNodeDefinitions();
    }

    this.nodePaletteService.nodeDefs$.subscribe((nodeDefs) => {
      this.updateCategories(nodeDefs);
    });
  }

  onSearchChange(): void {
    if (this.searchQuery.trim()) {
      const filtered = this.nodePaletteService.searchNodes(this.searchQuery);
      this.updateCategories(filtered);
      this.categories.forEach((cat) => (cat.expanded = true));
    } else {
      this.updateCategories(this.nodePaletteService.nodeDefs);
    }
    this.searchChange.emit(this.searchQuery);
  }

  toggleCategory(name: string): void {
    const category = this.categories.find((c) => c.name === name);
    if (category) {
      category.expanded = !category.expanded;
    }
  }

  onNodeDragStart(event: DragEvent, nodeDef: NodeDefinition): void {
    const dropData = {
      id: String(nodeDef.id),
      name: String(nodeDef.name),
      category: String(nodeDef.category),
      type: String(nodeDef.type),
      nodeDefId: String(nodeDef.id),
    };

    event.dataTransfer!.setData(
      'application/node-def',
      JSON.stringify(dropData),
    );
    event.dataTransfer!.effectAllowed = 'copy';
    this.nodeDragStart.emit(dropData);
  }

  private updateCategories(nodeDefs: NodeDefinition[]): void {
    const categoryMap = new Map<string, NodeDefinition[]>();

    nodeDefs.forEach((node) => {
      if (!categoryMap.has(node.category)) {
        categoryMap.set(node.category, []);
      }
      categoryMap.get(node.category)!.push(node);
    });

    const existingStates = new Map(
      this.categories.map((cat) => [cat.name, cat.expanded]),
    );

    this.categories = Array.from(categoryMap.entries())
      .map(([name, nodes]) => ({
        name,
        nodes: nodes.sort((a, b) => a.name.localeCompare(b.name)),
        expanded: existingStates.get(name) ?? false,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
