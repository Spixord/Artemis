export enum Mode {
  OBJECT = 'object',
  EDIT = 'edit',
  // future: SCULPT = 'sculpt', UV = 'uv', etc.
}

export type ModeChange = {
  prev: Mode | null;
  current: Mode;
};
