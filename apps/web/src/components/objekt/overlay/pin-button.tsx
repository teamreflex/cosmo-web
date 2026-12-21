import { type PinTarget, useToggleObjektPin } from "@/hooks/use-objekt-pin";
import { m } from "@/i18n/messages";
import { IconLoader2, IconPin, IconPinnedOff } from "@tabler/icons-react";
import { OverlayIcon, OverlayIconButton } from "./corner-overlay";

export default function PinObjekt(props: PinTarget) {
  const { collectionId, isPinned } = props;
  const { isPending, toggle } = useToggleObjektPin(props);

  return (
    <OverlayIconButton
      disabled={isPending}
      aria-label={
        isPinned
          ? m.objekt_overlay_unpin_aria({ collectionId })
          : m.objekt_overlay_pin_aria({ collectionId })
      }
      onClick={toggle}
    >
      {isPending ? (
        <OverlayIcon icon={IconLoader2} className="animate-spin" />
      ) : (
        <OverlayIcon icon={isPinned ? IconPinnedOff : IconPin} />
      )}
    </OverlayIconButton>
  );
}
