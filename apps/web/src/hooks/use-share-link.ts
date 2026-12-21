import { objektUrl } from "@/lib/client/objekt-util";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useCopyToClipboard } from "usehooks-ts";

/** How long the corner says a link was copied. */
const COPIED_LINGER = 2000;

/**
 * Copying a collection's link from its card's corner: the share button's handler and ref, and
 * whether the corner is saying it was copied.
 */
export function useShareLink(slug: string) {
  const [copied, setCopied] = useState(false);
  const [, copy] = useCopyToClipboard();
  const shareRef = useRef<HTMLButtonElement>(null);

  function share() {
    void copy(objektUrl(slug));
    const heldFocus = document.activeElement === shareRef.current;
    setCopied(true);

    window.setTimeout(() => {
      /**
       * The button is folded away while the corner says so, which drops the focus it held.
       * It takes the focus back once it has unfolded, unless something else has it by then.
       */
      flushSync(() => setCopied(false));
      if (heldFocus && document.activeElement === document.body) {
        shareRef.current?.focus({ preventScroll: true });
      }
    }, COPIED_LINGER);
  }

  return { copied, share, shareRef };
}
