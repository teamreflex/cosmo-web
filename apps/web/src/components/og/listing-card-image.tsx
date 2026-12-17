import { LogoSVG } from "@/components/logo";
import { withAlpha } from "@/lib/universal/colour";
import {
  halfTints,
  LABEL_GAP,
  LABEL_SIZE,
  MONEY_PILL,
  PILL,
  POSTER,
  posterNameSize,
  PRICE_TONE,
  SWAP_CENTER,
} from "@/lib/universal/listing-card";
import type {
  CardLabel,
  CardPill,
  CardPoster,
  CardRange,
  CardScene,
  FanCard,
  ListingCard,
  MoneyTile,
  RangeTile,
} from "@/lib/universal/listing-card";
import { OBJEKT_RADIUS, OG_CARD_FONTS } from "@/lib/universal/og-card";
import type { ListingType } from "@apollo/trades/listing";
import { IconCards } from "@tabler/icons-react";
import type { CSSProperties } from "react";

const BACKGROUND = "#141519";
const TEXT = "#f6f6f8";
const SOFT = "#c4c6cf";
const CARD_SHADOW = "0 18px 40px rgba(0, 0, 0, 0.5)";

/**
 * The site's badge colour for each listing type.
 */
const TYPE_COLORS = {
  trade: "#14b8a6",
  sell: "#f59e0b",
  buy: "#0ea5e9",
} satisfies Record<ListingType, string>;

type Props = {
  card: ListingCard;
  /** Where everything over the halves sits (cardScene()). */
  scene: CardScene;
  /** The src of an image that downloaded; null for one that didn't, which draws its placeholder. */
  shown: (src: string | null) => string | null;
};

/**
 * The 1200×630 OpenGraph card for a market listing, rendered to an image by
 * takumi rather than in the browser: what the poster offers on the left and
 * what they ask for on the right, each half tinted by its first picture,
 * with an arrow or the listing's ratio between them.
 */
export default function ListingCardImage({ card, scene, shown }: Props) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        display: "flex",
        overflow: "hidden",
        backgroundColor: BACKGROUND,
        color: TEXT,
        fontFamily: OG_CARD_FONTS.body,
      }}
    >
      {halfTints(card).map((tint, index) => {
        const image = shown(tint.image);
        return (
          <div
            key={index}
            style={{
              position: "absolute",
              left: index * 600,
              top: 0,
              width: 600,
              height: 630,
              display: "flex",
              overflow: "hidden",
              backgroundColor: BACKGROUND,
              backgroundImage: tint.ground,
            }}
          >
            {image !== null && (
              <img
                src={image}
                style={{
                  position: "absolute",
                  left: -90,
                  top: -160,
                  width: 780,
                  height: 950,
                  objectFit: "cover",
                  filter: "blur(48px)",
                  opacity: 0.32,
                }}
              />
            )}
          </div>
        );
      })}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: withAlpha(BACKGROUND, 0.42),
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 300,
          width: 1200,
          height: 330,
          backgroundImage: `linear-gradient(0deg, ${withAlpha(BACKGROUND, 0.85)} 0%, ${withAlpha(BACKGROUND, 0)} 100%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 1200,
          height: 150,
          backgroundImage: `linear-gradient(180deg, ${withAlpha(BACKGROUND, 0.6)} 0%, ${withAlpha(BACKGROUND, 0)} 100%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 599,
          top: 0,
          width: 2,
          height: 630,
          backgroundColor: "rgba(255, 255, 255, 0.16)",
        }}
      />

      <div
        style={{
          position: "absolute",
          left: 48,
          top: 34,
          width: 80,
          height: 48,
          display: "flex",
        }}
      >
        <LogoSVG colors="brand" />
      </div>
      <div
        style={{
          position: "absolute",
          left: 152,
          top: 36,
          height: 44,
          display: "flex",
          gap: 10,
        }}
      >
        {card.types.map(({ type, label }) => (
          <div
            key={type}
            style={{
              height: 44,
              padding: "0 18px",
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              fontSize: 28,
              fontWeight: 600,
              color: TYPE_COLORS[type],
              backgroundColor: withAlpha(TYPE_COLORS[type], 0.18),
            }}
          >
            {label}
          </div>
        ))}
      </div>
      <Poster poster={card.poster} />

      {scene.labels.map((label) => (
        <Label key={label.word} label={label} />
      ))}

      {scene.fans.map((fan, index) => (
        <Card key={`fan:${index}`} fan={fan} shown={shown} />
      ))}
      {scene.money.map((tile, index) => (
        <Money key={`money:${index}`} tile={tile} />
      ))}
      {scene.ranges.map((tile, index) => (
        <Range key={`range:${index}`} tile={tile} shown={shown} />
      ))}
      {scene.pills.map((pill, index) => (
        <Pill key={`pill:${index}`} pill={pill} />
      ))}

      {card.ratio === null ? (
        <div
          style={{
            position: "absolute",
            left: SWAP_CENTER.x - 48,
            top: SWAP_CENTER.y - 48,
            width: 96,
            height: 96,
            borderRadius: 48,
            backgroundColor: BACKGROUND,
            border: "3px solid rgba(255, 255, 255, 0.28)",
            boxShadow: "0 12px 30px rgba(0, 0, 0, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke={TEXT}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14" />
            <path d="M13 6l6 6-6 6" />
          </svg>
        </div>
      ) : (
        <div
          style={{
            position: "absolute",
            left: SWAP_CENTER.x - 80,
            top: SWAP_CENTER.y - 38,
            width: 160,
            height: 76,
            borderRadius: 999,
            backgroundColor: "#1e1a2e",
            border: "3px solid rgba(167, 139, 250, 0.6)",
            boxShadow: "0 12px 30px rgba(0, 0, 0, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: OG_CARD_FONTS.mono,
            fontSize: 38,
            fontWeight: 700,
            color: "#a78bfa",
            whiteSpace: "nowrap",
          }}
        >
          {card.ratio.give} : {card.ratio.get}
        </div>
      )}
    </div>
  );
}

/**
 * The poster as the listing page names them, "@" and their username or the
 * shortened address in mono, with their rating when they have one; a deleted
 * account's name is dimmed.
 */
function Poster({ poster }: { poster: CardPoster }) {
  const name = poster.kind === "deleted" ? poster.name : `@${poster.name}`;
  const rating = poster.kind === "deleted" ? null : poster.rating;

  return (
    <div
      style={{
        position: "absolute",
        right: 48,
        top: 32,
        maxWidth: POSTER.width,
        height: 52,
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: POSTER.gap,
        whiteSpace: "nowrap",
      }}
    >
      <div
        style={{
          fontFamily:
            poster.kind === "address" ? OG_CARD_FONTS.mono : OG_CARD_FONTS.body,
          fontSize: posterNameSize(name, rating),
          fontWeight: 700,
          color: poster.kind === "deleted" ? "#9a9caa" : TEXT,
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {name}
      </div>
      {rating !== null && (
        <div
          style={{
            flexShrink: 0,
            fontSize: POSTER.rating,
            fontWeight: 500,
            color: "#b9bbc6",
          }}
        >
          {rating}
        </div>
      )}
    </div>
  );
}

/**
 * A side's label: its word, what it holds, and a payment added to it. The
 * payment keeps its width, so anything it doesn't leave room for gives way.
 */
function Label({ label }: { label: CardLabel }) {
  return (
    <div
      style={{
        position: "absolute",
        left: label.x,
        top: 112,
        maxWidth: label.width,
        height: 44,
        display: "flex",
        alignItems: "center",
        gap: LABEL_GAP,
        whiteSpace: "nowrap",
        fontSize: LABEL_SIZE,
      }}
    >
      <div style={{ flexShrink: 0, fontWeight: 700 }}>{label.word}</div>
      {label.qualifier !== null && (
        <div
          style={{
            minWidth: 0,
            fontWeight: 500,
            color: SOFT,
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {label.qualifier}
        </div>
      )}
      {label.payment !== null && <MoneyPill text={label.payment} />}
    </div>
  );
}

function MoneyPill({ text }: { text: string }) {
  return (
    <div
      style={{
        flexShrink: 0,
        height: MONEY_PILL.height,
        padding: `0 ${MONEY_PILL.padding}px`,
        borderRadius: 999,
        display: "flex",
        alignItems: "center",
        fontSize: MONEY_PILL.size,
        fontWeight: 700,
        color: PRICE_TONE,
        // over the pictures it needs a ground of its own
        backgroundColor: withAlpha(BACKGROUND, 0.88),
        backgroundImage: `linear-gradient(${withAlpha(PRICE_TONE, 0.18)}, ${withAlpha(PRICE_TONE, 0.18)})`,
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </div>
  );
}

/**
 * One card of a fan: an objekt's front, a dashed range card with its
 * picture, or an empty card where an image failed to download.
 */
function Card({
  fan,
  shown,
}: {
  fan: FanCard;
  shown: (src: string | null) => string | null;
}) {
  const box: CSSProperties = {
    position: "absolute",
    left: fan.x,
    top: fan.y,
    width: fan.w,
    height: fan.h,
    borderRadius: fan.w * OBJEKT_RADIUS,
    transform: `rotate(${fan.rotate}deg)`,
    boxShadow: CARD_SHADOW,
  };
  if (fan.picture.kind === "range") {
    const { range } = fan.picture;
    return (
      <div
        style={{
          ...box,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#24252c",
          border: "3px dashed rgba(255, 255, 255, 0.32)",
        }}
      >
        <Avatar range={range} size={fan.w * 0.55} shown={shown} />
      </div>
    );
  }
  const image = shown(fan.picture.objekt.image);
  return image === null ? (
    <div style={{ ...box, backgroundColor: "#2a2c33" }} />
  ) : (
    <img src={image} style={{ ...box, objectFit: "cover" }} />
  );
}

/**
 * A payment's tile: what the side does with it, the amount, and its terms
 * under it.
 */
function Money({ tile }: { tile: MoneyTile }) {
  return (
    <div
      style={{
        position: "absolute",
        left: tile.x,
        top: tile.y,
        width: tile.w,
        height: tile.h,
        borderRadius: 24,
        backgroundColor: withAlpha(BACKGROUND, 0.55),
        border: `3px solid ${withAlpha(tile.tone, 0.55)}`,
        boxShadow: "0 18px 40px rgba(0, 0, 0, 0.45)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
      }}
    >
      <div style={{ fontSize: 30, fontWeight: 700, color: tile.tone }}>
        {tile.head}
      </div>
      <div
        style={{
          maxWidth: "100%",
          padding: `0 ${tile.inset}px`,
          fontWeight: 700,
          fontSize: tile.size,
          lineHeight: 1,
          textAlign: "center",
          ...(tile.face === "display"
            ? {
                fontFamily: OG_CARD_FONTS.display,
                textTransform: "uppercase",
                whiteSpace: "nowrap",
              }
            : { fontFamily: OG_CARD_FONTS.body }),
        }}
      >
        {tile.amount}
      </div>
      {tile.lines.map((line) => (
        <div
          key={line}
          style={{
            fontSize: 28,
            fontWeight: 500,
            color: "#d4d6de",
            textTransform: "lowercase",
          }}
        >
          {line}
        </div>
      ))}
    </div>
  );
}

/**
 * One range of a range row: its picture over its members or artists, its
 * season and its other values.
 */
function Range({
  tile,
  shown,
}: {
  tile: RangeTile;
  shown: (src: string | null) => string | null;
}) {
  const { range } = tile;
  return (
    <div
      style={{
        position: "absolute",
        left: tile.x,
        top: tile.y,
        width: tile.w,
        height: tile.h,
        padding: tile.compact ? "18px 14px" : "28px 16px",
        borderRadius: 24,
        backgroundColor: withAlpha(BACKGROUND, 0.55),
        border: "3px dashed rgba(255, 255, 255, 0.32)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: tile.compact ? 10 : 14,
        textAlign: "center",
      }}
    >
      <Avatar range={range} size={tile.compact ? 60 : 112} shown={shown} />
      {tile.compact ? (
        <CompactValues range={range} />
      ) : (
        <>
          {range.lead !== null && (
            <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1 }}>
              {range.lead}
            </div>
          )}
          {range.season === null ? (
            <div
              style={{
                fontSize: 28,
                fontWeight: 500,
                lineHeight: 1.1,
                color: SOFT,
              }}
            >
              any season
            </div>
          ) : (
            <SeasonPill season={range.season} />
          )}
          {range.details.map((detail) => (
            <div
              key={detail}
              style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1 }}
            >
              {detail}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/**
 * A compact tile's values on two lines, each cut short with an ellipsis:
 * the first of its members or artists, season and other values in bold,
 * the rest after it, or "any season" when nothing follows a lead.
 */
function CompactValues({ range }: { range: CardRange }) {
  const [first, ...rest] = [
    range.lead,
    range.season?.text ?? null,
    ...range.details,
  ].flatMap((value) => (value === null ? [] : [value]));
  const line: CSSProperties = {
    maxWidth: "100%",
    lineHeight: 1.1,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  };
  return (
    <>
      {first !== undefined && (
        <div style={{ ...line, fontSize: 30, fontWeight: 700 }}>{first}</div>
      )}
      <div style={{ ...line, fontSize: 28, fontWeight: 500, color: SOFT }}>
        {rest.length > 0 ? rest.join(" · ") : "any season"}
      </div>
    </>
  );
}

/**
 * A season in its colour, as the site's season badges are, or outlined for
 * several seasons or one without a colour.
 */
function SeasonPill({ season }: { season: NonNullable<CardRange["season"]> }) {
  return (
    <div
      style={{
        fontSize: 28,
        fontWeight: 600,
        lineHeight: 1,
        padding: "6px 16px",
        borderRadius: 999,
        whiteSpace: "nowrap",
        ...(season.color === null
          ? {
              color: "#c9cad1",
              border: "2px solid rgba(255, 255, 255, 0.35)",
            }
          : {
              color: season.color,
              border: `2px solid ${withAlpha(season.color, 0.5)}`,
              backgroundColor: withAlpha(season.color, 0.2),
            }),
      }}
    >
      {season.text}
    </div>
  );
}

/**
 * A range's picture in a ring of the member's colour, on white for an
 * artist's logo, or the cards icon the site's range cards show when it has
 * none.
 */
function Avatar({
  range,
  size,
  shown,
}: {
  range: CardRange;
  size: number;
  shown: (src: string | null) => string | null;
}) {
  const picture = shown(range.picture);
  const ring = Math.max(3, Math.round(size / 28));
  return (
    <div
      style={{
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: size / 2,
        border: `${ring}px solid ${range.color ?? "rgba(255, 255, 255, 0.3)"}`,
        backgroundColor: picture === null ? "#2a2c33" : "#ffffff",
        overflow: "hidden",
        display: "flex",
      }}
    >
      {picture === null ? (
        <IconCards
          size={size / 2}
          color={SOFT}
          stroke={1.75}
          style={{ margin: "auto" }}
        />
      ) : (
        <img
          src={picture}
          style={{
            width: size - ring * 2,
            height: size - ring * 2,
            objectFit: "cover",
          }}
        />
      )}
    </div>
  );
}

/**
 * A pill floating over the pictures, placed by its centre or its end.
 */
function Pill({ pill }: { pill: CardPill }) {
  return (
    // a wide row the pill is aligned within, so its own width never needs measuring
    <div
      style={{
        position: "absolute",
        top: pill.y,
        width: 600,
        left: pill.align === "center" ? pill.x - 300 : pill.x - 600,
        display: "flex",
        justifyContent: pill.align === "center" ? "center" : "flex-end",
      }}
    >
      {pill.tone === "money" ? (
        <MoneyPill text={pill.text} />
      ) : (
        <div
          style={{
            height: PILL.height,
            padding: `0 ${PILL.padding}px`,
            borderRadius: 999,
            display: "flex",
            alignItems: "center",
            whiteSpace: "nowrap",
            fontFamily:
              pill.tone === "mono" ? OG_CARD_FONTS.mono : OG_CARD_FONTS.body,
            fontSize: PILL.size,
            fontWeight: 700,
            color: TEXT,
            backgroundColor: withAlpha(BACKGROUND, 0.88),
            border: `${PILL.border}px solid rgba(255, 255, 255, 0.28)`,
          }}
        >
          {pill.text}
        </div>
      )}
    </div>
  );
}
