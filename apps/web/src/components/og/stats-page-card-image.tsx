import { PageWindow } from "@/components/og/page-window";
import { m } from "@/i18n/messages";
import { withAlpha } from "@/lib/universal/colour";
import { barSegments } from "@/lib/universal/og-card";
import { WINDOW_COLORS, WINDOW_CONTENT } from "@/lib/universal/page-window";
import {
  ARTIST_BAR,
  FIGURE_CARD,
  figureSize,
  millionsLabel,
  segmentContent,
} from "@/lib/universal/stats-page-card";
import type { StatsPageCard } from "@/lib/universal/stats-page-card";
import { artistColors } from "@/lib/utils";

/**
 * Each artist's colour in the bar. idntt's navy is too dark to read on the card's ground, so its
 * segment takes a lighter blue of the same hue.
 */
const SEGMENT_COLORS = { ...artistColors, idntt: "#4f63c9" };

/**
 * The room a segment's logo takes, which stays empty for a logo that didn't download.
 */
const LOGO = {
  width: ARTIST_BAR.logo,
  height: ARTIST_BAR.logo,
  flexShrink: 0,
};

type Props = {
  card: StatsPageCard;
};

/**
 * The 1200×630 OpenGraph card for the stats page, rendered to an image by takumi rather than in
 * the browser: three all-time figures, and a bar of collections by artist.
 */
export default function StatsPageCardImage({ card }: Props) {
  const figures = [
    {
      label: m.stats_total_objekts(),
      value: card.objekts.toLocaleString("en-US"),
    },
    {
      label: "Collections",
      value: card.collections.toLocaleString("en-US"),
    },
    { label: "Transfers", value: millionsLabel(card.transfers) },
  ];
  const size = figureSize(figures.map((figure) => figure.value));
  const widths = barSegments(
    card.artists.map((artist) => artist.collections),
    ARTIST_BAR.width,
    ARTIST_BAR.gap,
  );

  return (
    <PageWindow page="stats">
      <div
        style={{
          position: "absolute",
          left: WINDOW_CONTENT.left,
          top: 184,
          width: WINDOW_CONTENT.width,
          display: "flex",
          gap: FIGURE_CARD.gap,
        }}
      >
        {figures.map((figure) => (
          <div
            key={figure.label}
            style={{
              width: FIGURE_CARD.width,
              height: 188,
              display: "flex",
              flexDirection: "column",
              gap: 18,
              padding: `32px ${FIGURE_CARD.padding}px`,
              borderRadius: 14,
              border: `${FIGURE_CARD.border}px solid ${WINDOW_COLORS.border}`,
              backgroundColor: WINDOW_COLORS.panel,
            }}
          >
            <div style={{ fontSize: 30, fontWeight: 600 }}>{figure.label}</div>
            <div
              style={{
                fontSize: size,
                fontWeight: 700,
                lineHeight: 1,
                letterSpacing: "-0.01em",
                whiteSpace: "nowrap",
              }}
            >
              {figure.value}
            </div>
          </div>
        ))}
      </div>

      <div
        style={{
          position: "absolute",
          left: WINDOW_CONTENT.left,
          top: 428,
          width: ARTIST_BAR.width,
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div style={{ fontSize: 30, fontWeight: 600 }}>
          Collections by artist
        </div>
        <div style={{ height: 72, display: "flex", gap: ARTIST_BAR.gap }}>
          {card.artists.map((artist, index) => {
            const width = widths[index] ?? 0;
            if (width === 0) return null;
            const color = SEGMENT_COLORS[artist.id];
            const content = segmentContent(width, artist.name);
            return (
              <div
                key={artist.id}
                style={{
                  width,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  gap: ARTIST_BAR.logoGap,
                  padding: `0 ${ARTIST_BAR.padding}px`,
                  overflow: "hidden",
                  borderRadius: 10,
                  border: `${ARTIST_BAR.border}px solid ${withAlpha(color, 0.6)}`,
                  backgroundColor: withAlpha(color, 0.22),
                }}
              >
                {content !== "empty" &&
                  (artist.logo === null ? (
                    <div style={LOGO} />
                  ) : (
                    <img
                      src={artist.logo}
                      style={{
                        ...LOGO,
                        borderRadius: ARTIST_BAR.logo / 2,
                        objectFit: "cover",
                      }}
                    />
                  ))}
                {content === "logo-name" && (
                  <div
                    style={{
                      fontSize: ARTIST_BAR.nameSize,
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {artist.name}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </PageWindow>
  );
}
