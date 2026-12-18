import { LogoSVG } from "@/components/logo";
import { withAlpha } from "@/lib/universal/colour";
import {
  cardPalette,
  eraNameSize,
  NAME_LINE_HEIGHT,
  NAME_TRACKING,
  NAME_WIDTH,
  nameSize,
  objektWidth,
  sameName,
} from "@/lib/universal/event-card";
import type { EventCard } from "@/lib/universal/event-card";
import {
  OBJEKT_ASPECT,
  OBJEKT_RADIUS,
  OG_CARD_FONTS,
} from "@/lib/universal/og-card";
import { getSeasonColor } from "@/lib/universal/seasons";

const BACKGROUND = "#141519";
const META = "#e4e5ea";
const TEXT_SHADOW =
  "0 2px 4px rgba(0, 0, 0, 0.35), 0 4px 18px rgba(0, 0, 0, 0.35)";
const CARD_SHADOW =
  "0 18px 40px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.4)";

/**
 * Dark underlay beneath a season pill, so its 20% fill reads the same on any backdrop.
 */
const PILL_UNDERLAY = "rgba(20, 21, 25, 0.6)";

/**
 * Tilt of each objekt in the row, left to right, in degrees.
 */
const TILTS = [-2.5, 1.5, -1];

type Props = {
  card: EventCard;
};

/**
 * The 1200×630 OpenGraph card for an event, rendered to an image by takumi
 * rather than in the browser.
 */
export default function EventCardImage({ card }: Props) {
  const palette = cardPalette(card.color);
  // an event without objekts gets faint outlines in their place, as an empty profile does
  const width = objektWidth(card.objekts.length || TILTS.length);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        display: "flex",
        overflow: "hidden",
        backgroundColor: BACKGROUND,
        color: "#f6f6f8",
        fontFamily: OG_CARD_FONTS.body,
      }}
    >
      {/* the events page header: the image blurred over a gradient of its colour */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `linear-gradient(180deg, ${palette.tone} 0%, ${withAlpha(palette.tone, 0.7)} 50%, ${withAlpha(palette.tone, 0.2)} 100%)`,
        }}
      />
      {card.image !== null && (
        <img
          src={card.image}
          style={{
            position: "absolute",
            left: -60,
            top: -32,
            width: 1320,
            height: 694,
            objectFit: "cover",
            filter: "blur(40px)",
            opacity: 0.5,
          }}
        />
      )}
      {palette.veil > 0 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: withAlpha(palette.tone, palette.veil),
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 210,
          width: "100%",
          height: 420,
          backgroundImage: `linear-gradient(0deg, ${BACKGROUND} 0%, ${withAlpha(BACKGROUND, 0)} 100%)`,
        }}
      />

      <div
        style={{
          position: "absolute",
          left: 48,
          top: 40,
          width: 80,
          height: 48,
          display: "flex",
          filter: "drop-shadow(0 2px 6px rgba(0, 0, 0, 0.5))",
        }}
      >
        <LogoSVG colors="brand" />
      </div>

      <div
        style={{
          position: "absolute",
          left: 876,
          top: 28,
          height: 72,
          display: "flex",
          alignItems: "center",
          gap: 16,
        }}
      >
        {card.artist.logo !== null && (
          <img
            src={card.artist.logo}
            style={{
              width: 72,
              height: 72,
              objectFit: "cover",
              borderRadius: 36,
              border: "2px solid rgba(255, 255, 255, 0.22)",
            }}
          />
        )}
        <div
          style={{
            fontSize: 32,
            fontWeight: 700,
            lineHeight: 1,
            textShadow: TEXT_SHADOW,
          }}
        >
          {card.artist.name}
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          left: 48,
          top: 128,
          width: NAME_WIDTH,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            fontFamily: OG_CARD_FONTS.display,
            // matches Halvar Breit Bold for glyphs drawn by a fallback font
            fontWeight: 700,
            fontSize: nameSize(card.name),
            lineHeight: NAME_LINE_HEIGHT,
            letterSpacing: `${NAME_TRACKING}em`,
            textTransform: "uppercase",
            textShadow: TEXT_SHADOW,
            lineClamp: 3,
          }}
        >
          {card.name}
        </div>

        <div
          style={{
            marginTop: 18,
            height: 44,
            display: "flex",
            alignItems: "center",
            gap: 16,
            fontSize: 28,
            lineHeight: 1,
            whiteSpace: "nowrap",
          }}
        >
          <div
            style={{ fontWeight: 500, color: META, textShadow: TEXT_SHADOW }}
          >
            {card.type}
          </div>
          {card.seasons.map((season) => (
            <SeasonPill key={season} season={season} />
          ))}
        </div>

        {card.dates !== null && (
          <div
            style={{
              marginTop: 12,
              fontSize: 28,
              fontWeight: 500,
              lineHeight: 1,
              whiteSpace: "nowrap",
              color: META,
              textShadow: TEXT_SHADOW,
            }}
          >
            {card.dates}
          </div>
        )}

        <div style={{ marginTop: 30, display: "flex", gap: 24 }}>
          {card.objekts.length === 0
            ? TILTS.map((tilt) => (
                <div
                  key={tilt}
                  style={{
                    ...objektStyle(width, tilt),
                    border: "2px solid rgba(255, 255, 255, 0.12)",
                  }}
                />
              ))
            : card.objekts.map((src, i) => (
                <img
                  key={src}
                  src={src}
                  style={{
                    ...objektStyle(width, TILTS[i] ?? 0),
                    objectFit: "cover",
                    boxShadow: CARD_SHADOW,
                  }}
                />
              ))}
        </div>
      </div>

      <EraPanel card={card} ink={palette.ink} />
    </div>
  );
}

function objektStyle(width: number, tilt: number) {
  return {
    width,
    height: Math.round(width * OBJEKT_ASPECT),
    borderRadius: width * OBJEKT_RADIUS,
    transform: `rotate(${tilt}deg)`,
  };
}

/**
 * The platform's season badge: text in the season's colour over a 20% fill
 * and a 50% border, or a neutral outline for a season without a colour.
 */
export function SeasonPill({ season }: { season: string }) {
  const color = getSeasonColor(season);
  return (
    <div
      style={{
        fontSize: 26,
        fontWeight: 600,
        lineHeight: 1,
        padding: "7px 18px",
        borderRadius: 999,
        backgroundColor: PILL_UNDERLAY,
        ...(color === null
          ? { color: META, border: "2px solid rgba(255, 255, 255, 0.35)" }
          : {
              color,
              border: `2px solid ${withAlpha(color, 0.5)}`,
              backgroundImage: `linear-gradient(${withAlpha(color, 0.2)}, ${withAlpha(color, 0.2)})`,
            }),
      }}
    >
      {season}
    </div>
  );
}

/**
 * The era's art in the event's colour, with the era's name unless the event
 * is named after it, and the event's objekt count.
 */
function EraPanel({ card, ink }: { card: EventCard; ink: string }) {
  return (
    <div
      style={{
        position: "absolute",
        left: 876,
        top: 128,
        width: 276,
        height: 540,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        borderRadius: 16,
        backgroundColor: card.color,
        color: ink,
        border: "2px solid rgba(255, 255, 255, 0.2)",
        boxShadow: "0 18px 40px rgba(0, 0, 0, 0.55)",
      }}
    >
      {card.era.image === null ? (
        <div style={{ width: 272, height: 272, flexShrink: 0 }} />
      ) : (
        <img
          src={card.era.image}
          style={{ width: 272, height: 272, flexShrink: 0, objectFit: "cover" }}
        />
      )}
      <div
        style={{
          padding: "16px 18px 0",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {!sameName(card.name, card.era.name) && (
          <div
            style={{
              fontSize: eraNameSize(card.era.name),
              fontWeight: 700,
              lineHeight: 1.15,
              lineClamp: 2,
            }}
          >
            {card.era.name}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div
            style={{
              fontFamily: OG_CARD_FONTS.display,
              fontSize: 64,
              lineHeight: 0.95,
            }}
          >
            {card.objektCount.toLocaleString("en-US")}
          </div>
          <div
            style={{
              fontSize: 30,
              fontWeight: 700,
              lineHeight: 1.1,
              opacity: 0.85,
            }}
          >
            {card.objektCount === 1 ? "objekt" : "objekts"}
          </div>
        </div>
      </div>
    </div>
  );
}
