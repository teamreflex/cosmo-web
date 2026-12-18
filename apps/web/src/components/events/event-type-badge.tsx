import { eventTypeIcons } from "@/components/events/event-type-icons";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { eventTypes } from "@apollo/database/web/types";
import type { EventTypeKey } from "@apollo/database/web/types";

type EventTypeBadgeProps = {
  eventType: EventTypeKey;
  className?: string;
};

export default function EventTypeBadge({
  eventType,
  className,
}: EventTypeBadgeProps) {
  const Icon = eventTypeIcons[eventType];
  const label = eventTypes[eventType].label;

  return (
    <Badge variant="secondary" className={cn("shadow-xs", className)}>
      <Icon className="size-4" />
      <span>{label}</span>
    </Badge>
  );
}
