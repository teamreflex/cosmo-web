import {
  PageWindow,
  WindowList,
  WindowRow,
  WindowTag,
} from "@/components/og/page-window";
import { m } from "@/i18n/messages";
import { GRAVITY_TYPE_COLORS } from "@/lib/universal/gravity-card";
import type { GravityPageCard } from "@/lib/universal/gravity-page-card";
import { WINDOW_COLORS } from "@/lib/universal/page-window";

type Props = {
  card: GravityPageCard;
};

/**
 * The 1200×630 OpenGraph card for the gravity page, rendered to an image by takumi rather than in
 * the browser: its latest past gravities as the page lists them.
 */
export default function GravityPageCardImage({ card }: Props) {
  return (
    <PageWindow page="gravity">
      <WindowList>
        {card.gravities.map((gravity, index) => (
          <WindowRow
            key={`${gravity.title}:${index}`}
            image={gravity.banner}
            title={gravity.title}
            dates={gravity.dates}
            last={index === card.gravities.length - 1}
          >
            <WindowTag {...GRAVITY_TYPE_COLORS[gravity.type]}>
              {gravity.type === "grand-gravity"
                ? m.gravity_badge_grand()
                : m.gravity_badge_event()}
            </WindowTag>
            <div
              style={{
                width: 60,
                height: 60,
                flexShrink: 0,
                display: "flex",
                overflow: "hidden",
                borderRadius: 30,
                backgroundColor: WINDOW_COLORS.secondary,
                boxShadow: `0 0 0 3px ${WINDOW_COLORS.secondary}`,
              }}
            >
              {gravity.artistLogo !== null && (
                <img
                  src={gravity.artistLogo}
                  style={{ width: 60, height: 60, objectFit: "cover" }}
                />
              )}
            </div>
          </WindowRow>
        ))}
      </WindowList>
    </PageWindow>
  );
}
