import { PageWindow, WindowList, WindowTag } from "@/components/og/page-window";
import { listingTypeLabels } from "@/lib/client/trade-listings";
import { withAlpha } from "@/lib/universal/colour";
import { LISTING_TYPE_COLORS } from "@/lib/universal/listing-card";
import type {
  MarketPageCard,
  MarketPageCardObjekt,
} from "@/lib/universal/market-page-card";
import { OBJEKT_ASPECT, OBJEKT_RADIUS } from "@/lib/universal/og-card";
import { WINDOW_COLORS } from "@/lib/universal/page-window";
import { IconArrowRight } from "@tabler/icons-react";

const OBJEKT_WIDTH = 88;

type Props = {
  card: MarketPageCard;
};

/**
 * The 1200×630 OpenGraph card for the market, rendered to an image by takumi rather than in the
 * browser: a few trades as the market's feed lists them, each poster offering one objekt for
 * another.
 */
export default function MarketPageCardImage({ card }: Props) {
  return (
    <PageWindow page="market">
      <WindowList>
        {card.trades.map((trade, index) => (
          <div
            key={trade.poster}
            style={{
              height: 156,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              gap: 24,
              padding: "0 28px",
              borderBottom:
                index === card.trades.length - 1
                  ? undefined
                  : `2px solid ${WINDOW_COLORS.rule}`,
            }}
          >
            <div
              style={{
                width: 160,
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div
                style={{
                  fontSize: 30,
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {trade.poster}
              </div>
              <div style={{ fontSize: 28, color: WINDOW_COLORS.muted }}>
                {trade.rating}
              </div>
            </div>
            <Objekt objekt={trade.offers} />
            <IconArrowRight
              size={36}
              stroke={2}
              color={WINDOW_COLORS.muted}
              style={{ flexShrink: 0 }}
            />
            <Objekt objekt={trade.asks} />
            <div style={{ marginLeft: "auto", display: "flex" }}>
              <WindowTag
                color={LISTING_TYPE_COLORS.trade}
                background={withAlpha(LISTING_TYPE_COLORS.trade, 0.18)}
              >
                {listingTypeLabels.trade()}
              </WindowTag>
            </div>
          </div>
        ))}
      </WindowList>
    </PageWindow>
  );
}

/**
 * An objekt's front beside its name on two lines, the member over the collection.
 */
function Objekt({ objekt }: { objekt: MarketPageCardObjekt }) {
  const front = {
    width: OBJEKT_WIDTH,
    height: Math.round(OBJEKT_WIDTH * OBJEKT_ASPECT),
    flexShrink: 0,
    borderRadius: OBJEKT_WIDTH * OBJEKT_RADIUS,
  };
  return (
    <div
      style={{
        width: 330,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 16,
      }}
    >
      {objekt.image === null ? (
        <div style={{ ...front, border: `2px solid ${WINDOW_COLORS.rule}` }} />
      ) : (
        <img src={objekt.image} style={{ ...front, objectFit: "cover" }} />
      )}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
          fontSize: 28,
          lineHeight: 1.25,
          whiteSpace: "nowrap",
        }}
      >
        <div style={{ fontWeight: 600 }}>{objekt.member}</div>
        <div style={{ color: WINDOW_COLORS.muted }}>{objekt.code}</div>
      </div>
    </div>
  );
}
