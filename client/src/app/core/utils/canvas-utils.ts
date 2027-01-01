export function setCanvasSize(canvas: HTMLCanvasElement, cssWidth: number, cssHeight: number): void {
  canvas.width = cssWidth;
  canvas.height = cssHeight;
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
}
