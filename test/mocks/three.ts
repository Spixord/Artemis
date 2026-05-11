const mockGeometry = {
  dispose: jest.fn(),
  attributes: { pos: {} },
  index: {},
};

const mockTexture = {
  isTexture: true,
  dispose: jest.fn(),
};

const mockMaterial = {
  dispose: jest.fn(),
  map: mockTexture,
};

const mockMesh = {
  geometry: mockGeometry,
  material: mockMaterial,
  parent: { remove: jest.fn() },
};

// Mock WebGL context for HTMLCanvasElement - needed for THREE.WebGLRenderer
Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  value: () => ({
    createTexture: () => ({}),
    getExtension: () => ({}),
    viewport: () => {},
    bindTexture: () => {},
    clear: () => {},
    clearColor: () => {},
    drawArrays: () => {},
  }),
});

// Mock THREE.js classes
jest.mock('three', () => {
  class MockBufferAttribute {
    array: Float32Array;
    itemSize: number;
    constructor(array: Float32Array, itemSize: number) {
      this.array = array;
      this.itemSize = itemSize;
    }
    setArray(arr: Float32Array) {
      this.array = arr;
    }
    clone() {
      return new MockBufferAttribute(this.array.slice(), this.itemSize);
    }
  }

  return {
    // Scene graph
    Scene: jest.fn().mockImplementation(() => ({
      add: jest.fn(),
      remove: jest.fn(),
      children: [],
    })),

    // Geometry
    BufferGeometry: jest.fn().mockImplementation(() => mockGeometry),
    BufferAttribute: MockBufferAttribute,

    Texture: jest.fn().mockImplementation(() => mockTexture),

    Material: jest.fn().mockImplementation(() => mockMaterial),

    // Mesh
    Mesh: jest.fn().mockImplementation(() => mockMesh),

    Object3D: jest.fn().mockImplementation(() => ({
      children: [],
      parent: null,
      add: jest.fn(),
      remove: jest.fn(),
    })),

    // WebGLRenderer
    WebGLRenderer: jest.fn().mockImplementation(() => ({
      setSize: jest.fn(),
      render: jest.fn(),
      dispose: jest.fn(),
      domElement: document.createElement('canvas'),
    })),
  };
});
