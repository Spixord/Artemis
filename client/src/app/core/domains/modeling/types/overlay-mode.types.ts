export enum OverlayType {
  VERTEX = 'vertex',
  EDGE = 'edge',
  FACE = 'face',
}

/** Maps OverlayType to the u8 value expected by set_overlay_mode / dispatch_pick_overlay. */
export const OVERLAY_MODE_U8: Record<OverlayType, number> = {
  [OverlayType.VERTEX]: 0,
  [OverlayType.EDGE]: 1,
  [OverlayType.FACE]: 2,
};
