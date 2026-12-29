import { type PointerEvent, useState } from "react";

/**
 * Whether the mouse is over an element. Touch is left out, because a finger scrolling past a card
 * isn't pointing at it.
 */
export function useMouseHover() {
  const [isHovered, setIsHovered] = useState(false);

  return {
    isHovered,
    hoverHandlers: {
      onPointerEnter: (event: PointerEvent) => setIsHovered(event.pointerType === "mouse"),
      onPointerLeave: () => setIsHovered(false),
    },
  };
}
