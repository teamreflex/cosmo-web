import { preloadObjektEffect } from "@/hooks/use-objekt-effect";
import { createKonamiTracker, KONAMI_CODE, SHAKE_SWINGS } from "@/lib/universal/snow-gestures";
import { useCallback, useEffect } from "react";
import { create } from "zustand";

type CrystalSnowState = {
  isOn: boolean;
  toggle: () => void;
};

/**
 * Whether snow is falling on objekt cards. It isn't stored, so a reload clears it for anyone who
 * can't remember how they started it.
 */
export const useCrystalSnow = create<CrystalSnowState>()((set) => ({
  isOn: false,
  toggle: () => set((state) => ({ isOn: !state.isOn })),
}));

function listenForKonamiCode() {
  const trackKey = createKonamiTracker();
  const controller = new AbortController();

  window.addEventListener(
    "keydown",
    (event) => {
      const progress = trackKey(event.key);
      // nobody gets this far by accident, and the rest takes about as long as the effect to load
      if (progress === 5) preloadObjektEffect("snow");
      if (progress === KONAMI_CODE.length) useCrystalSnow.getState().toggle();
    },
    // before the dialog around the card can keep a key to itself
    { signal: controller.signal, capture: true },
  );

  return () => controller.abort();
}

let listeningCards = 0;
let stopListening = () => {};

/**
 * Toggles the snow on the Konami code while a card is on show, or on shaking the card. Returns the
 * handler for the card's swings.
 */
export function useSnowGestures(isEnabled: boolean) {
  useEffect(() => {
    if (!isEnabled) return;
    // cards can stack, such as a sheet over a dialog, and one listener counts each key once
    if (listeningCards++ === 0) stopListening = listenForKonamiCode();
    return () => {
      if (--listeningCards === 0) stopListening();
    };
  }, [isEnabled]);

  return useCallback(
    (swings: number) => {
      if (!isEnabled) return;
      if (swings === 3) preloadObjektEffect("snow");
      if (swings === SHAKE_SWINGS) useCrystalSnow.getState().toggle();
    },
    [isEnabled],
  );
}
