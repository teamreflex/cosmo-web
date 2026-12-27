import { preloadObjektEffect } from "@/hooks/use-objekt-effect";
import { m } from "@/i18n/messages";

type Props = {
  isOn: boolean;
  onToggle: () => void;
};

const preload = () => preloadObjektEffect("reprint");

/**
 * Switches a card between the original and its Reprint Series version, on collections that have
 * one.
 */
export default function ObjektReprintToggle({ isOn, onToggle }: Props) {
  return (
    <button
      className="flex h-5 min-w-5 items-center justify-center rounded-sm px-0.5 font-cosmo text-[11px] leading-none font-black transition-all hover:scale-110 aria-pressed:bg-(--objekt-text-color) aria-pressed:text-(--objekt-background-color)"
      onPointerEnter={preload}
      onFocus={preload}
      onClick={onToggle}
      aria-pressed={isOn}
      aria-label={m.aria_show_reprint()}
    >
      RS
    </button>
  );
}
