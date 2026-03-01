export function setCanvasSize(canvas: HTMLCanvasElement, cssWidth: number, cssHeight: number): void {
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
}
