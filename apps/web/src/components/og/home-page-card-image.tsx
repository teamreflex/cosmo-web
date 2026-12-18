import { PageWindow } from "@/components/og/page-window";
import { HOME_PAGE_CARD_OBJEKTS } from "@/lib/universal/home-page-card";
import type { HomePageCard } from "@/lib/universal/home-page-card";
import { OBJEKT_ASPECT, OBJEKT_RADIUS } from "@/lib/universal/og-card";
import { WINDOW_COLORS, WINDOW_CONTENT } from "@/lib/universal/page-window";

const OBJEKT_GAP = 16;

/**
 * Width of each objekt, so the row of them fills the window's width.
 */
const OBJEKT_WIDTH = Math.floor(
  (WINDOW_CONTENT.width - (HOME_PAGE_CARD_OBJEKTS - 1) * OBJEKT_GAP) /
    HOME_PAGE_CARD_OBJEKTS,
);

const LOGO = { width: 42, height: 42, borderRadius: 21 };

type Props = {
  card: HomePageCard;
};

/**
 * The 1200×630 OpenGraph card for the objekt index, rendered to an image by takumi rather than in
 * the browser: the artists as badges, the index's total, and its newest objekts.
 */
export default function HomePageCardImage({ card }: Props) {
  return (
    <PageWindow page="objekts">
      <div
        style={{
          position: "absolute",
          ...WINDOW_CONTENT,
          height: 60,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", gap: 14 }}>
          {card.artists.map((artist) => (
            <div
              key={artist.name}
              style={{
                height: 60,
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "0 24px 0 8px",
                borderRadius: 999,
                border: `2px solid ${WINDOW_COLORS.secondary}`,
                backgroundColor: WINDOW_COLORS.panel,
              }}
            >
              {artist.logo === null ? (
                <div
                  style={{ ...LOGO, backgroundColor: WINDOW_COLORS.secondary }}
                />
              ) : (
                <img
                  src={artist.logo}
                  style={{ ...LOGO, objectFit: "cover" }}
                />
              )}
              <div style={{ fontSize: 28, fontWeight: 600, lineHeight: 1 }}>
                {artist.name}
              </div>
            </div>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 10,
            fontSize: 28,
            color: WINDOW_COLORS.muted,
          }}
        >
          <div
            style={{ fontSize: 32, fontWeight: 700, color: WINDOW_COLORS.text }}
          >
            {card.total.toLocaleString("en-US")}
          </div>
          {card.total === 1 ? "collection" : "collections"}
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          left: WINDOW_CONTENT.left,
          top: 230,
          display: "flex",
          gap: OBJEKT_GAP,
        }}
      >
        {card.objekts.map((src) => (
          <img
            key={src}
            src={src}
            style={{
              width: OBJEKT_WIDTH,
              height: Math.round(OBJEKT_WIDTH * OBJEKT_ASPECT),
              flexShrink: 0,
              borderRadius: OBJEKT_WIDTH * OBJEKT_RADIUS,
              objectFit: "cover",
            }}
          />
        ))}
      </div>
    </PageWindow>
  );
}
