import { preloadObjektEffect } from "@/hooks/use-objekt-effect";
import { m } from "@/i18n/messages";
import { IconSparkles } from "@tabler/icons-react";

type Props = {
  isOn: boolean;
  onToggle: () => void;
};

const preload = () => preloadObjektEffect("reprint");

/**
 * Switches a card between the original and its Reprint Series version, on collections that have
 * one. It is an icon because the letters RS in a card's corner read as saying the copy is one.
 */
export default function ObjektReprintToggle({ isOn, onToggle }: Props) {
  return (
    <button
      className="flex size-5 items-center justify-center rounded-sm transition-all hover:scale-110 aria-pressed:bg-(--objekt-text-color) aria-pressed:text-(--objekt-background-color)"
      onPointerEnter={preload}
      onFocus={preload}
      onClick={onToggle}
      aria-pressed={isOn}
      aria-label={m.aria_show_reprint()}
      title={m.aria_show_reprint()}
    >
      <IconSparkles className="size-4.5" />
    </button>
  );
}
