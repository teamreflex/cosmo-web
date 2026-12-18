import { LogoSVG } from "@/components/logo";
import { m } from "@/i18n/messages";
import { withAlpha } from "@/lib/universal/colour";
import {
  BAND_WIDTH,
  BANNER,
  BAR_GAP,
  candidateList,
  COLUMN,
  GRAVITY_TYPE_COLORS,
  KEY,
  LIST,
  OTHERS_SWATCH,
  resultKey,
  shareLabel,
  totalSize,
} from "@/lib/universal/gravity-card";
import type { GravityCard } from "@/lib/universal/gravity-card";
import {
  barSegments,
  OG_CARD_FONTS,
  OG_CARD_HEIGHT,
  OG_CARD_WIDTH,
} from "@/lib/universal/og-card";
import type { CSSProperties } from "react";

const BACKGROUND = "#0e0f13";
const META = "#d4d5db";
const MUTED = "#a3a5ad";
const RULE = "1px solid rgba(255, 255, 255, 0.12)";

/**
 * The band before there are results to stack in it.
 */
const PLAIN_BAND = "#2a2b32";

const PILL: CSSProperties = {
  fontSize: 26,
  fontWeight: 700,
  lineHeight: 1,
  borderRadius: 999,
  whiteSpace: "nowrap",
};

type Props = {
  card: GravityCard;
  /** bannerFit() of the banner as downloaded. */
  bannerFit: "cover" | "contain";
};

/**
 * The 1200×630 OpenGraph card for a gravity, rendered to an image by takumi rather than in the
 * browser: COSMO's banner as the poster it is, a band down the middle that stacks the results by
 * share once they are final, and beside it what is being decided or how it was decided.
 */
export default function GravityCardImage({ card, bannerFit }: Props) {
  const view =
    card.state.kind === "results"
      ? {
          ...card.state,
          key: resultKey(card.state.candidates, card.round !== null),
        }
      : card.state;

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
      {card.banner !== null && (
        <img
          src={card.banner}
          style={{
            position: "absolute",
            left: 540,
            top: -120,
            width: 780,
            height: 870,
            objectFit: "cover",
            filter: "blur(56px)",
            opacity: 0.85,
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          left: BANNER.width,
          top: 0,
          width: OG_CARD_WIDTH - BANNER.width,
          height: OG_CARD_HEIGHT,
          backgroundImage: `linear-gradient(180deg, ${withAlpha(BACKGROUND, 0.74)} 0%, ${withAlpha(BACKGROUND, 0.86)} 100%)`,
        }}
      />
      {card.banner !== null && (
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: BANNER.width,
            height: BANNER.height,
            display: "flex",
            overflow: "hidden",
          }}
        >
          {bannerFit === "contain" && (
            <img
              src={card.banner}
              style={{
                position: "absolute",
                left: -40,
                top: -40,
                width: BANNER.width + 80,
                height: BANNER.height + 80,
                objectFit: "cover",
                filter: "blur(40px)",
                opacity: 0.6,
              }}
            />
          )}
          <img
            src={card.banner}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: BANNER.width,
              height: BANNER.height,
              objectFit: bannerFit,
            }}
          />
        </div>
      )}

      <Band resultKey={view.kind === "results" ? view.key : null} />

      <div
        style={{
          position: "absolute",
          left: COLUMN.left,
          top: COLUMN.top,
          width: COLUMN.width,
          height: COLUMN.height,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{ height: 52, display: "flex", alignItems: "center", gap: 14 }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              overflow: "hidden",
              backgroundColor: "#ffffff",
              display: "flex",
              flexShrink: 0,
            }}
          >
            {card.artist.logo !== null && (
              <img
                src={card.artist.logo}
                style={{ width: 52, height: 52, objectFit: "cover" }}
              />
            )}
          </div>
          <div style={{ fontSize: 30, fontWeight: 700, whiteSpace: "nowrap" }}>
            {card.artist.name}
          </div>
          <div
            style={{
              ...PILL,
              ...GRAVITY_TYPE_COLORS[card.type],
              padding: "6px 14px",
            }}
          >
            {card.type === "grand-gravity"
              ? m.gravity_badge_grand()
              : m.gravity_badge_event()}
          </div>
          <div style={{ flexGrow: 1 }} />
          <div style={{ width: 70, height: 42, display: "flex" }}>
            <LogoSVG colors="brand" />
          </div>
        </div>

        {card.round !== null && (
          <div style={{ marginTop: 16, display: "flex" }}>
            <div
              style={{
                ...PILL,
                padding: "7px 16px",
                backgroundColor: "rgba(255, 255, 255, 0.14)",
                color: "#f0f0f4",
              }}
            >
              {card.round}
            </div>
          </div>
        )}

        {view.kind === "candidates" ? (
          <Candidates
            dates={view.dates}
            candidates={view.candidates}
            round={card.round !== null}
          />
        ) : (
          <Results voters={view.voters} resultKey={view.key} />
        )}
      </div>
    </div>
  );
}

type ResultKey = ReturnType<typeof resultKey>;

/**
 * The full-height band between the banner and the text: the results stacked by share, or plain
 * before there are any, and for a round nobody voted in.
 */
function Band(props: { resultKey: ResultKey | null }) {
  const segments =
    props.resultKey === null
      ? []
      : [
          ...props.resultKey.rows,
          ...(props.resultKey.others === null
            ? []
            : [{ ...props.resultKey.others, color: OTHERS_SWATCH }]),
        ];
  const heights = barSegments(
    segments.map((segment) => segment.como),
    OG_CARD_HEIGHT,
    BAR_GAP,
  );

  return (
    <div
      style={{
        position: "absolute",
        left: BANNER.width,
        top: 0,
        width: BAND_WIDTH,
        height: OG_CARD_HEIGHT,
        display: "flex",
        flexDirection: "column",
        gap: BAR_GAP,
        backgroundColor: heights.some((height) => height > 0)
          ? BACKGROUND
          : PLAIN_BAND,
      }}
    >
      {segments.map(
        (segment, index) =>
          (heights[index] ?? 0) > 0 && (
            <div
              key={index}
              style={{
                width: BAND_WIDTH,
                height: heights[index],
                flexShrink: 0,
                backgroundColor: segment.color,
              }}
            />
          ),
      )}
    </div>
  );
}

function Candidates(props: {
  dates: [string, string];
  candidates: string[];
  round: boolean;
}) {
  const list = candidateList(props.candidates, props.round);
  const count = props.candidates.length;

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div
        style={{
          marginTop: 28,
          display: "flex",
          flexDirection: "column",
          fontSize: 28,
          fontWeight: 500,
          lineHeight: "36px",
          color: META,
          whiteSpace: "nowrap",
        }}
      >
        <div>{props.dates[0]}</div>
        <div>{props.dates[1]}</div>
      </div>
      <div
        style={{
          marginTop: 36,
          fontSize: 28,
          fontWeight: 600,
          lineHeight: "36px",
          color: MUTED,
        }}
      >
        {count === 1 ? "1 candidate" : `${count} candidates`}
      </div>
      <div
        style={{
          marginTop: LIST.top,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {list.rows.map((lines, index) => (
          <div
            key={index}
            style={{ ...LIST_ROW, display: "flex", flexDirection: "column" }}
          >
            {lines.map((line, number) => (
              <Line key={number}>{line}</Line>
            ))}
          </div>
        ))}
        {list.more > 0 && (
          <div style={{ ...LIST_ROW, color: MUTED }}>
            {`+${list.more} more`}
          </div>
        )}
      </div>
    </div>
  );
}

const LIST_ROW: CSSProperties = {
  borderTop: RULE,
  padding: `${LIST.padding}px 0`,
  fontSize: LIST.size,
  fontWeight: 700,
  lineHeight: `${LIST.lineHeight}px`,
};

/**
 * One line of a name the card broke itself, cut short with an ellipsis if it still overflows.
 */
function Line(props: { children: string }) {
  return (
    <div
      style={{
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      {props.children}
    </div>
  );
}

function Results(props: { voters: number; resultKey: ResultKey }) {
  const key = props.resultKey;
  const total = key.total.toLocaleString("en");

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div
        style={{
          marginTop: 26,
          height: 64,
          display: "flex",
          alignItems: "baseline",
          gap: 12,
          whiteSpace: "nowrap",
        }}
      >
        <div
          style={{
            fontFamily: OG_CARD_FONTS.display,
            fontWeight: 700,
            fontSize: totalSize(total),
            lineHeight: 1,
          }}
        >
          {total}
        </div>
        <div style={{ fontSize: 30, fontWeight: 700, color: META }}>COMO</div>
      </div>
      <div
        style={{
          marginTop: 8,
          fontSize: 28,
          fontWeight: 500,
          lineHeight: "36px",
          color: MUTED,
        }}
      >
        {`from ${props.voters.toLocaleString("en")} ${props.voters === 1 ? "voter" : "voters"}`}
      </div>
      <div
        style={{
          marginTop: KEY.top,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {key.rows.map((row, index) => (
          <KeyRow
            key={index}
            color={row.color}
            lines={row.lines}
            padding={key.padding}
            share={shareLabel(row.como, key.total)}
          />
        ))}
        {key.others !== null && (
          <KeyRow
            color={OTHERS_SWATCH}
            ink="#b9bbc3"
            lines={[
              key.others.count === 1 ? "1 other" : `${key.others.count} others`,
            ]}
            padding={key.padding}
            share={shareLabel(key.others.como, key.total)}
          />
        )}
      </div>
    </div>
  );
}

function KeyRow(props: {
  color: string;
  ink?: string;
  lines: string[];
  padding: number;
  share: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: KEY.gap,
        borderTop: RULE,
        padding: `${props.padding}px 0`,
        color: props.ink,
      }}
    >
      <div
        style={{
          width: KEY.swatch,
          height: KEY.swatch,
          borderRadius: 5,
          flexShrink: 0,
          backgroundColor: props.color,
        }}
      />
      <div
        style={{
          flexGrow: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          fontSize: KEY.size,
          fontWeight: 700,
          lineHeight: `${KEY.lineHeight}px`,
        }}
      >
        {props.lines.map((line, index) => (
          <Line key={index}>{line}</Line>
        ))}
      </div>
      <div
        style={{
          flexShrink: 0,
          fontFamily: OG_CARD_FONTS.display,
          fontWeight: 700,
          fontSize: KEY.shareSize,
          lineHeight: 1,
        }}
      >
        {props.share}
      </div>
    </div>
  );
}
