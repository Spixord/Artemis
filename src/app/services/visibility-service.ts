export class VisibilityService {
  private visibilityMap: Map<string, boolean> = new Map();

  constructor() {}

  // Register an item with an initial visibility state
  register(id: string, isVisible: boolean = false): void {
    this.visibilityMap.set(id, isVisible);
  }

  // Toggle the visibility of an item
  toggle(id: string): void {
    if (this.visibilityMap.has(id)) {
      this.visibilityMap.set(id, !this.visibilityMap.get(id));
    } else {
      console.warn(`ID ${id} not found. Please register it first.`);
    }
  }

  // Set visibility explicitly
  setVisibility(id: string, isVisible: boolean): void {
    if (this.visibilityMap.has(id)) {
      this.visibilityMap.set(id, isVisible);
    } else {
      console.warn(`ID ${id} not found. Please register it first.`);
    }
  }

  // Get the visibility status of an item
  isVisible(id: string): boolean {
    return this.visibilityMap.get(id) || false;
  }
}
