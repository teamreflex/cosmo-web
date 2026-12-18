import { eventTypeIcons } from "@/components/events/event-type-icons";
import { SeasonPill } from "@/components/og/event-card-image";
import {
  PageWindow,
  WindowList,
  WindowRow,
  WindowTag,
} from "@/components/og/page-window";
import { withAlpha } from "@/lib/universal/colour";
import type {
  EventsPageCard,
  EventsPageCardRow,
} from "@/lib/universal/events-page-card";
import { WINDOW_COLORS } from "@/lib/universal/page-window";
import { eventTypes } from "@apollo/database/web/types";

const BADGE_TEXT = "#e6e6ea";

type Props = {
  card: EventsPageCard;
};

/**
 * The 1200×630 OpenGraph card for the events page, rendered to an image by takumi rather than in
 * the browser: the latest ended events as the page lists them, under the first one's colour and
 * blurred image as the page's header draws them.
 */
export default function EventsPageCardImage({ card }: Props) {
  const [first] = card.events;
  return (
    <PageWindow
      page="events"
      backdrop={first === undefined ? undefined : <Backdrop event={first} />}
    >
      <WindowList background={withAlpha(WINDOW_COLORS.panel, 0.92)}>
        {card.events.map((event, index) => (
          <WindowRow
            key={`${event.name}:${index}`}
            image={event.image}
            title={event.name}
            dates={event.dates}
            last={index === card.events.length - 1}
          >
            <Badges event={event} />
          </WindowRow>
        ))}
      </WindowList>
    </PageWindow>
  );
}

/**
 * The events page's header: a gradient of the event's colour under its image, blurred and faded
 * into the page.
 */
function Backdrop({ event }: { event: EventsPageCardRow }) {
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: "100%",
        height: 430,
        display: "flex",
      }}
    >
      {event.color !== null && (
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: "100%",
            height: 420,
            backgroundImage: `linear-gradient(180deg, ${event.color} 0%, ${withAlpha(event.color, 0.7)} 50%, ${withAlpha(event.color, 0.2)} 100%)`,
          }}
        />
      )}
      {event.image !== null && (
        <div
          style={{
            position: "absolute",
            left: -60,
            top: -60,
            width: 1320,
            height: 480,
            display: "flex",
            overflow: "hidden",
            opacity: 0.5,
          }}
        >
          {/* 10% larger than its box, as the page scales it, so the blur's soft edge is cut off */}
          <img
            src={event.image}
            style={{
              position: "absolute",
              left: -66,
              top: -24,
              width: 1452,
              height: 528,
              objectFit: "cover",
              filter: "blur(30px)",
            }}
          />
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 140,
          width: "100%",
          height: 290,
          backgroundImage: `linear-gradient(0deg, ${WINDOW_COLORS.background} 0%, ${withAlpha(WINDOW_COLORS.background, 0)} 100%)`,
        }}
      />
    </div>
  );
}

/**
 * The row's era over its seasons and type, as the page's list stacks them.
 */
function Badges({ event }: { event: EventsPageCardRow }) {
  const TypeIcon = eventTypeIcons[event.type];
  return (
    <div
      style={{
        flexShrink: 0,
        maxWidth: 480,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 10,
      }}
    >
      <div
        style={{
          maxWidth: "100%",
          height: 42,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 14px 0 6px",
          borderRadius: 999,
          border: "2px solid rgba(255, 255, 255, 0.14)",
          backgroundColor: "rgba(255, 255, 255, 0.08)",
          fontSize: 26,
          fontWeight: 500,
          color: BADGE_TEXT,
        }}
      >
        {event.era.image !== null && (
          <img
            src={event.era.image}
            style={{
              width: 30,
              height: 30,
              flexShrink: 0,
              borderRadius: 4,
              objectFit: "cover",
            }}
          />
        )}
        <div
          style={{
            minWidth: 0,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {event.era.name}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {event.seasons.map((season) => (
          <SeasonPill key={season} season={season} />
        ))}
        <WindowTag color={BADGE_TEXT} background={WINDOW_COLORS.secondary}>
          <TypeIcon size={26} stroke={2} color={BADGE_TEXT} />
          {eventTypes[event.type].label}
        </WindowTag>
      </div>
    </div>
  );
}
