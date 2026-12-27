import { m } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { IconWaveSine } from "@tabler/icons-react";
import type { MouseEvent } from "react";

type Props = {
  playing: boolean;
  onToggle: () => void;
};

/**
 * Play button for collections with hasAudio=true. Toggles whether the parent
 * renders the unmuted frontMedia video in place of the static front image.
 */
export default function ObjektAudio({ playing, onToggle }: Props) {
  function handleClick(e: MouseEvent<HTMLButtonElement>) {
    // don't trigger the parent FlippableObjekt's flip
    e.stopPropagation();
    onToggle();
  }

  return (
    <button
      className="transition-all hover:scale-110 focus:outline-none"
      onClick={handleClick}
      aria-label={playing ? m.aria_pause_audio() : m.aria_play_audio()}
    >
      <IconWaveSine className={cn("h-5 w-5", playing && "animate-audio-pulse")} />
    </button>
  );
}
