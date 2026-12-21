import { useToggleObjektLock } from "@/hooks/use-objekt-lock";
import { m } from "@/i18n/messages";
import { IconLoader2, IconLock, IconLockOpen } from "@tabler/icons-react";
import { OverlayIcon, OverlayIconButton } from "./corner-overlay";

type Props = {
  tokenId: number;
  isLocked: boolean;
};

export default function LockObjekt({ tokenId, isLocked }: Props) {
  const { isPending, toggle } = useToggleObjektLock(tokenId, isLocked);

  return (
    <OverlayIconButton
      disabled={isPending}
      aria-label={
        isLocked ? m.objekt_overlay_unlock_aria() : m.objekt_overlay_lock_aria()
      }
      onClick={toggle}
    >
      {isPending ? (
        <OverlayIcon icon={IconLoader2} className="animate-spin" />
      ) : (
        <OverlayIcon icon={isLocked ? IconLock : IconLockOpen} />
      )}
    </OverlayIconButton>
  );
}
