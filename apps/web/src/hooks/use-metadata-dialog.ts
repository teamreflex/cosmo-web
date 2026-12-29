import { createContext, useContext } from "react";
import * as z from "zod";

export const objektMetadataTabSchema = z.enum(["metadata", "serials", "pricing"]);
export type ObjektMetadataTab = z.infer<typeof objektMetadataTabSchema>;

/**
 * Where the sheet lands when opened: a serial pre-fills the serial input on
 * the serials tab, and a tab opens that tab directly.
 */
export type MetadataDialogTarget =
  { type: "serial"; serial: number } | { type: "tab"; tab: ObjektMetadataTab };

export type MetadataDialogOptions = {
  target?: MetadataDialogTarget;
  /** whether it was opened from a Reprint Series copy, which the card is then shown as */
  isReprint?: boolean;
};

export type MetadataDialogContextValue = {
  open: (slug: string, options?: MetadataDialogOptions) => void;
  close: () => void;
  /** starts downloading the sheet's content, for a pointer reaching a trigger */
  preload: () => void;
};

export const MetadataDialogContext = createContext<MetadataDialogContextValue | null>(null);

/**
 * Imperative handle for the shared metadata Sheet. `open(slug)` opens the
 * dialog; a serial target also pre-fills the serial input and lands on the
 * serials tab regardless of URL navigation timing.
 */
export function useMetadataDialog() {
  const ctx = useContext(MetadataDialogContext);
  if (!ctx) {
    throw new Error("useMetadataDialog must be used within MetadataDialogProvider");
  }
  return ctx;
}
