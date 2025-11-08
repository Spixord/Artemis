import 'jest-preset-angular/setup-jest';
import '@testing-library/jest-dom';
// global mocks for WebGL/Canvas
Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  value: () => {
    return {
      // minimal subset used by your code
      createTexture: () => ({}),
      getExtension: () => ({}),
      viewport: () => {},
      bindTexture: () => {},
    };
  },
});
