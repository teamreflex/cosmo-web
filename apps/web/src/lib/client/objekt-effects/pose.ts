/** How the card is being held on this frame, as COSMO passes it to an effect. */
export type CardPose = {
  width: number;
  height: number;
  /** turn of the face on show, so the back reads 0 when it faces the viewer */
  degrees: number;
  tilt: number;
  /** seconds since the effect appeared */
  time: number;
  isFront: boolean;
};

/** Values by uniform name; a scalar is a single-item array. */
export type Uniforms = Record<string, readonly number[]>;

/** The viewer's distance from the card in pixels, matching the flip's own perspective. */
export const VIEW_DISTANCE = 1000;
