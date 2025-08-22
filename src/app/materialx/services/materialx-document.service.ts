import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  MaterialXDocument,
  MaterialXGraph,
} from '@app/materialx/interfaces/materialx.types';

@Injectable({
  providedIn: 'root',
})
export class MaterialXDocumentService {
  private documentSubject = new BehaviorSubject<MaterialXDocument | null>(null);
  private loadingSubject = new BehaviorSubject<boolean>(false);

  document$ = this.documentSubject.asObservable();
  loading$ = this.loadingSubject.asObservable();

  constructor() {}

  createDocument(name: string = 'Untitled'): MaterialXDocument {
    const document: MaterialXDocument = {
      version: '1.38',
      graphs: [
        {
          id: 'main_graph',
          name: 'Main Graph',
          nodes: [],
          connections: [],
        },
      ],
      nodeDefinitions: this.getDefaultNodeDefinitions(),
    };

    this.documentSubject.next(document);
    return document;
  }

  async loadDocument(file: File): Promise<MaterialXDocument> {
    this.loadingSubject.next(true);

    try {
      const content = await file.text();

      if (file.name.endsWith('.mtlx')) {
        // Parse MaterialX XML format
        return this.parseXMLDocument(content);
      } else if (file.name.endsWith('.json')) {
        // Parse JSON format (for development/testing)
        return JSON.parse(content) as MaterialXDocument;
      } else {
        throw new Error('Unsupported file format');
      }
    } catch (error) {
      console.error('Failed to load MaterialX document:', error);
      throw error;
    } finally {
      this.loadingSubject.next(false);
    }
  }

  exportDocument(format: 'mtlx' | 'json' = 'mtlx'): string {
    const document = this.documentSubject.value;
    if (!document) {
      throw new Error('No document loaded');
    }

    if (format === 'json') {
      return JSON.stringify(document, null, 2);
    } else {
      return this.generateXMLDocument(document);
    }
  }

  updateGraph(graphId: string, graph: Partial<MaterialXGraph>): void {
    const document = this.documentSubject.value;
    if (!document) return;

    const graphIndex = document.graphs.findIndex((g) => g.id === graphId);
    if (graphIndex !== -1) {
      document.graphs[graphIndex] = {
        ...document.graphs[graphIndex],
        ...graph,
      };
      this.documentSubject.next({ ...document });
    }
  }

  private parseXMLDocument(xmlContent: string): MaterialXDocument {
    // Basic XML parsing - in production, you'd use a proper XML parser
    // This is a simplified implementation for the base setup
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlContent, 'text/xml');

    // TODO: Implement full MaterialX XML parsing
    return this.createDocument('Imported Document');
  }

  private generateXMLDocument(document: MaterialXDocument): string {
    // TODO: Implement MaterialX XML generation
    return `<?xml version="1.0"?>
<materialx version="${document.version}">
  <!-- Generated MaterialX document -->
</materialx>`;
  }

  private getDefaultNodeDefinitions(): Record<string, any> {
    return {
      standard_surface: {
        type: 'standard_surface',
        category: 'surface',
        inputs: {
          base: { type: 'float', defaultValue: 0.8 },
          base_color: { type: 'color3', defaultValue: [0.8, 0.8, 0.8] },
          diffuse_roughness: { type: 'float', defaultValue: 0.0 },
          metalness: { type: 'float', defaultValue: 0.0 },
          specular: { type: 'float', defaultValue: 1.0 },
          specular_color: { type: 'color3', defaultValue: [1, 1, 1] },
          specular_roughness: { type: 'float', defaultValue: 0.2 },
          specular_IOR: { type: 'float', defaultValue: 1.5 },
          specular_anisotropy: { type: 'float', defaultValue: 0.0 },
          specular_rotation: { type: 'float', defaultValue: 0.0 },
          transmission: { type: 'float', defaultValue: 0.0 },
          transmission_color: { type: 'color3', defaultValue: [1, 1, 1] },
          transmission_depth: { type: 'float', defaultValue: 0.0 },
          transmission_scatter: { type: 'color3', defaultValue: [0, 0, 0] },
          transmission_scatter_anisotropy: { type: 'float', defaultValue: 0.0 },
          transmission_dispersion: { type: 'float', defaultValue: 0.0 },
          transmission_extra_roughness: { type: 'float', defaultValue: 0.0 },
          subsurface: { type: 'float', defaultValue: 0.0 },
          subsurface_color: { type: 'color3', defaultValue: [1, 1, 1] },
          subsurface_radius: { type: 'color3', defaultValue: [1, 1, 1] },
          subsurface_scale: { type: 'float', defaultValue: 1.0 },
          subsurface_anisotropy: { type: 'float', defaultValue: 0.0 },
          sheen: { type: 'float', defaultValue: 0.0 },
          sheen_color: { type: 'color3', defaultValue: [1, 1, 1] },
          sheen_roughness: { type: 'float', defaultValue: 0.3 },
          coat: { type: 'float', defaultValue: 0.0 },
          coat_color: { type: 'color3', defaultValue: [1, 1, 1] },
          coat_roughness: { type: 'float', defaultValue: 0.1 },
          coat_anisotropy: { type: 'float', defaultValue: 0.0 },
          coat_rotation: { type: 'float', defaultValue: 0.0 },
          coat_IOR: { type: 'float', defaultValue: 1.5 },
          coat_normal: { type: 'vector3', defaultValue: [0, 0, 1] },
          thin_film_thickness: { type: 'float', defaultValue: 0.0 },
          thin_film_IOR: { type: 'float', defaultValue: 1.5 },
          emission: { type: 'float', defaultValue: 0.0 },
          emission_color: { type: 'color3', defaultValue: [1, 1, 1] },
          opacity: { type: 'color3', defaultValue: [1, 1, 1] },
          thin_walled: { type: 'boolean', defaultValue: false },
          normal: { type: 'vector3', defaultValue: [0, 0, 1] },
          tangent: { type: 'vector3', defaultValue: [1, 0, 0] },
        },
        outputs: {
          out: { type: 'surfaceshader' },
        },
      },
    };
  }
}
