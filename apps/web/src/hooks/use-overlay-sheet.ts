import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * How long a mouse rests on the handle before the sheet opens under it. A click on the handle
 * comes sooner than this, so it lands on a handle that hasn't started to move.
 */
const HOVER_DWELL = 150;

/**
 * How long after a hover opens the sheet a click on the handle still means "open". The handle
 * is under the pointer until the sheet has unfolded, so a click that soon is the end of the
 * same reach for it, not a wish to close.
 */
const HOVER_SETTLE = 450;

/** How long a landed action shows its tick before the sheet folds away. */
const DONE_LINGER = 700;

type SheetState<TPane extends string> = {
  /** both close on a press anywhere else, and `hover` also when the pointer leaves */
  status: "closed" | "hover" | "press";
  /** the pane last pushed over the first, kept while it slides away */
  pane: TPane | null;
  /** whether that pane is the one showing */
  isPushed: boolean;
  /** how many times the sheet has opened */
  openings: number;
};

/** A sheet folded back to its chip, whose panes stay as they were until it next opens. */
function closed<TPane extends string>(
  state: SheetState<TPane>,
): SheetState<TPane> {
  return { ...state, status: "closed" };
}

/** A sheet back on its first pane, with the pane it left kept to slide away. */
function popped<TPane extends string>(
  state: SheetState<TPane>,
): SheetState<TPane> {
  return { ...state, isPushed: false };
}

/** A sheet that stays open until a press lands elsewhere. */
function pressed<TPane extends string>(
  state: SheetState<TPane>,
): SheetState<TPane> {
  return { ...state, status: "press" };
}

/**
 * State for an overlay sheet: whether it is open and how it got there, and which pane is pushed
 * over its first one. A mouse opens it by resting on the handle, and anything opens it by
 * pressing the handle. Its body is only worth rendering once `armed`, the first sign that this
 * card's sheet is wanted.
 */
export function useOverlaySheet<TPane extends string = never>() {
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  // whether the sheet was last worked with a pointer and not the keyboard
  const byPointer = useRef(false);
  // when a hover last opened the sheet, on the monotonic clock
  const hoveredAt = useRef(0);
  // the timer of a mouse resting on the handle
  const dwell = useRef<number | undefined>(undefined);
  // the timer of a landed action waiting to fold the sheet away
  const linger = useRef<number | undefined>(undefined);
  // whether the keyboard's focus was inside the sheet when it last opened, closed or changed pane
  const heldFocus = useRef(false);
  const [armed, setArmed] = useState(false);
  const [state, setState] = useState<SheetState<TPane>>({
    status: "closed",
    pane: null,
    isPushed: false,
    openings: 0,
  });

  const isOpen = state.status !== "closed";

  /**
   * Only a focus the keyboard is driving follows the sheet around. One that a pointer leaves
   * behind stays on whatever it pressed.
   */
  function noteFocus() {
    heldFocus.current =
      !byPointer.current &&
      (rootRef.current?.contains(document.activeElement) ?? false);
  }

  function cancelDwell() {
    window.clearTimeout(dwell.current);
    dwell.current = undefined;
  }

  useEffect(
    () => () => {
      window.clearTimeout(dwell.current);
      window.clearTimeout(linger.current);
    },
    [],
  );

  /**
   * Opens the sheet on its first pane. A fold still waiting from the last time it was open is
   * dropped, so it can't close this one.
   */
  function open(status: "hover" | "press") {
    window.clearTimeout(linger.current);
    setState((current) =>
      current.status === "closed"
        ? {
            status,
            pane: null,
            isPushed: false,
            openings: current.openings + 1,
          }
        : current,
    );
  }

  function close() {
    noteFocus();
    /**
     * The handle takes the focus back now, so a dialog the sheet hands off to returns it there
     * when it closes. A handle that is folded away while open gets it once it is back.
     */
    if (heldFocus.current) handleRef.current?.focus({ preventScroll: true });
    setState(closed);
  }

  function pop() {
    noteFocus();
    setState(popped);
  }

  /**
   * An open sheet listens to the whole page. A press outside it closes it, which is also how
   * opening another card's sheet closes this one. Escape reaches it wherever the focus is, since a
   * mouse leaves the focus on the page; with the focus inside the sheet, the sheet's own key
   * handler has it.
   */
  useEffect(() => {
    if (!isOpen) return;

    function isInside(target: EventTarget | null) {
      return (
        target instanceof Node && (rootRef.current?.contains(target) ?? false)
      );
    }

    function handlePointerDown(event: globalThis.PointerEvent) {
      if (!isInside(event.target)) setState(closed);
    }

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || isInside(event.target)) return;
      setState((current) =>
        current.isPushed ? popped(current) : closed(current),
      );
    }

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  /**
   * A control going inert drops the focus it held, so the header picks it up: Back while a pane
   * is pushed, and otherwise the handle.
   */
  useEffect(() => {
    if (!heldFocus.current) return;
    heldFocus.current = false;

    // unless something outside the sheet, such as a dialog it opened, has taken the focus
    const active = document.activeElement;
    if (active !== document.body && !rootRef.current?.contains(active)) return;

    rootRef.current
      ?.querySelector<HTMLElement>("[data-sheet-focus]:not([inert], [inert] *)")
      ?.focus({ preventScroll: true });
  }, [isOpen, state.isPushed]);

  return {
    armed,
    isOpen,
    isPushed: state.isPushed,
    /** the pushed pane to render: the one showing, or the one sliding away */
    pane: state.pane,
    /** changes each time the sheet opens, to key content that starts afresh when it does */
    openings: state.openings,
    close,
    /** closes once a landed action has had time to show its tick */
    closeSoon: () => {
      window.clearTimeout(linger.current);
      linger.current = window.setTimeout(close, DONE_LINGER);
    },
    push: (pane: TPane) => {
      noteFocus();
      // a pushed pane is a commitment, so the pointer wandering off no longer closes the sheet
      setState((current) => ({ ...pressed(current), pane, isPushed: true }));
    },
    pop,
    rootProps: {
      ref: rootRef,
      onPointerEnter: () => setArmed(true),
      onFocus: () => setArmed(true),
      onPointerLeave: () => {
        if (state.status === "hover") close();
      },
      // the focus moving on to something else, such as the next card, leaves the sheet behind
      onBlur: (event: FocusEvent) => {
        if (
          isOpen &&
          event.relatedTarget instanceof Node &&
          !rootRef.current?.contains(event.relatedTarget)
        ) {
          setState(closed);
        }
      },
      onPointerDown: () => {
        byPointer.current = true;
      },
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Escape") {
          byPointer.current = false;
          return;
        }
        if (!isOpen) return;
        event.stopPropagation();
        if (state.isPushed) {
          pop();
        } else {
          close();
        }
        // a pointer's focus is dropped, so the key press doesn't light up whatever it was left on
        if (
          byPointer.current &&
          document.activeElement instanceof HTMLElement
        ) {
          document.activeElement.blur();
        }
      },
    },
    /**
     * A press on the header of a sheet a hover opened keeps it open. The select tick is left out,
     * so ticking one card after another leaves no sheet open behind it.
     */
    headerProps: {
      onPointerDown: (event: PointerEvent) => {
        if (
          state.status === "hover" &&
          !(
            event.target instanceof Element &&
            event.target.closest("[data-sheet-lead]")
          )
        ) {
          setState(pressed);
        }
      },
    },
    handleProps: {
      ref: handleRef,
      /**
       * A mouse opens the sheet by moving onto the handle and resting there. Entering isn't
       * enough, because a handle also slides under a pointer that is holding still, when the
       * page scrolls or the chip changes width.
       */
      onPointerMove: (event: PointerEvent) => {
        if (
          event.pointerType !== "mouse" ||
          isOpen ||
          dwell.current !== undefined
        ) {
          return;
        }
        setArmed(true);
        dwell.current = window.setTimeout(() => {
          dwell.current = undefined;
          hoveredAt.current = performance.now();
          open("hover");
        }, HOVER_DWELL);
      },
      onPointerLeave: cancelDwell,
      // a press is on its way to being a click, which opens the sheet itself
      onPointerDown: cancelDwell,
      onClick: () => {
        cancelDwell();
        if (isOpen && performance.now() - hoveredAt.current < HOVER_SETTLE) {
          setState(pressed);
        } else if (isOpen) {
          close();
        } else {
          noteFocus();
          setArmed(true);
          open("press");
        }
      },
    },
  };
}
