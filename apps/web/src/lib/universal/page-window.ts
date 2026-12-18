/**
 * Colours of the cards that are windows onto a page (PageWindow), the site's dark theme.
 */
export const WINDOW_COLORS = {
  background: "#141519",
  text: "#f4f4f6",
  muted: "#9d9fa8",
  /** A card or list on the page. */
  panel: "#1a1b20",
  /** A neutral badge, and the ground under a logo or in place of a missing image. */
  secondary: "#2a2c32",
  /** Edge of a card or list, and the navbar's bottom edge. */
  border: "rgba(255, 255, 255, 0.09)",
  /** Rule between a list's rows. */
  rule: "#2a2b31",
};

/**
 * The box under the navbar that a page's content sits in, 40px in from each side of the card.
 */
export const WINDOW_CONTENT = { left: 40, top: 130, width: 1120 };

/**
 * How many rows (WindowRow) fit the list under the navbar.
 */
export const WINDOW_LIST_ROWS = 4;
