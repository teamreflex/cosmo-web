import { useAuthenticated } from "@/hooks/use-authenticated";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useProfileLocks, useProfilePins } from "@/hooks/use-profile";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { useMemo } from "react";
import ObjektPanel from "./objekt-panel";
import SerialTicketList from "./serial-ticket-list";

type Props = {
  collection: Objekt.Collection;
  tokens: Objekt.Token[];
  /** whether any copy is a Reprint Series one, which the card is then shown as */
  isReprint: boolean;
};

export default function DetailContent({ collection, tokens, isReprint }: Props) {
  const authenticated = useAuthenticated();
  const isDesktop = useMediaQuery();
  const pins = useProfilePins();
  const lockedObjekts = useProfileLocks();

  const pinSet = useMemo(
    () =>
      new Set(pins.flatMap((pin) => (pin.kind === "objekt" ? [pin.objekt.objekt.tokenId] : []))),
    [pins],
  );
  const lockedSet = useMemo(() => new Set(lockedObjekts), [lockedObjekts]);

  return (
    /**
     * --objekt-width shrinks the card on short viewports to leave room for the
     * serial list, and the desktop card column is sized around it.
     */
    <div
      className="grid min-h-0 flex-1 [--objekt-width:min(220px,calc(40dvh*(var(--aspect-photocard))))] data-[desktop=false]:grid-cols-1 data-[desktop=false]:grid-rows-[auto_1fr] data-[desktop=true]:grid-cols-[calc(var(--objekt-width)+6rem)_1fr] data-[desktop=true]:overflow-hidden sm:[--objekt-width:min(280px,calc(50dvh*(var(--aspect-photocard))))]"
      data-desktop={isDesktop}
    >
      <ObjektPanel collection={collection} isReprint={isReprint} isDesktop={isDesktop} />

      <SerialTicketList
        collection={collection}
        tokens={tokens}
        authenticated={authenticated}
        pins={pinSet}
        locked={lockedSet}
      />
    </div>
  );
}
