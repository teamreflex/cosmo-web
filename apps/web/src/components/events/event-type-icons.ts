import type { EventTypeKey } from "@apollo/database/web/types";
import {
  IconCalendar,
  IconDisc,
  IconHeartHandshake,
  IconMapPin,
  IconPackage,
  IconPlane,
  IconShoppingBag,
  IconSparkles,
} from "@tabler/icons-react";

/**
 * The icon beside each event type's name.
 */
export const eventTypeIcons = {
  seasonal: IconCalendar,
  album: IconDisc,
  merch: IconPackage,
  offline: IconMapPin,
  shop: IconShoppingBag,
  collaboration: IconHeartHandshake,
  promotional: IconSparkles,
  tour: IconPlane,
} satisfies Record<EventTypeKey, React.ElementType>;
