import PinObjekt from "@/components/objekt/overlay/pin-button";
import { m } from "@/i18n/messages";
import { reasonLabel, unsendableReason } from "@/lib/client/objekt-util";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { IconLock, IconMailOff, IconPin } from "@tabler/icons-react";
import ActionSheet from "./action-sheet";
import {
  CornerOverlay,
  OverlayActionRow,
  OverlayIcon,
  OverlayStatusRail,
} from "./corner-overlay";
import OverlayStatus from "./overlay-status";

type Props = {
  collection: Objekt.Collection;
  token: Objekt.Token;
  authenticated: boolean;
  isLocked: boolean;
  isPinned: boolean;
  isPin: boolean;
};

/**
 * The top-left corner of a profile's objekt card. A pin shows that it is one and nothing else,
 * with a button for its owner to unpin it. On any other card its owner gets the action sheet, and
 * anyone else gets what is true of the objekt, when something is.
 */
export default function ActionOverlay({
  collection,
  token,
  authenticated,
  isLocked,
  isPinned,
  isPin,
}: Props) {
  if (isPin) {
    return (
      <CornerOverlay corner="top-left">
        <OverlayActionRow>
          {authenticated ? (
            <PinObjekt
              collectionId={collection.collectionId}
              tokenId={token.tokenId}
              isPinned={isPinned}
            />
          ) : (
            <OverlayIcon icon={IconPin} />
          )}
        </OverlayActionRow>
        <OverlayStatusRail>
          <OverlayStatus>{m.objekt_overlay_pinned()}</OverlayStatus>
        </OverlayStatusRail>
      </CornerOverlay>
    );
  }

  if (authenticated) {
    return (
      <ActionSheet
        collection={collection}
        token={token}
        isLocked={isLocked}
        isPinned={isPinned}
      />
    );
  }

  const reason = unsendableReason(token);
  if (reason === undefined && !isLocked) return null;

  return (
    <CornerOverlay corner="top-left">
      <OverlayActionRow>
        {isLocked && <OverlayIcon icon={IconLock} />}
        {reason !== undefined && <OverlayIcon icon={IconMailOff} />}
      </OverlayActionRow>
      <OverlayStatusRail>
        <OverlayStatus>
          {reason === undefined ? m.common_locked() : reasonLabel(reason)}
        </OverlayStatus>
      </OverlayStatusRail>
    </CornerOverlay>
  );
}
