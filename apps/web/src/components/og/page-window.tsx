import { LogoSVG } from "@/components/logo";
import { m } from "@/i18n/messages";
import { withAlpha } from "@/lib/universal/colour";
import { OG_CARD_FONTS } from "@/lib/universal/og-card";
import { WINDOW_COLORS, WINDOW_CONTENT } from "@/lib/universal/page-window";
import { IconCalendarEvent } from "@tabler/icons-react";
import type { ReactNode } from "react";

/**
 * The navbar's links in the site's order, each named as the site names it.
 */
const LINKS = [
  { page: "objekts", label: m.objekts_header },
  { page: "stats", label: m.nav_objekt_stats },
  { page: "events", label: m.events_header },
  { page: "gravity", label: m.gravity_header },
  { page: "market", label: m.market_header },
] as const;

const NAVBAR_HEIGHT = 104;

type WindowProps = {
  /** The navbar link underlined as the page the card shows. */
  page: (typeof LINKS)[number]["page"];
  /** Drawn behind the navbar, which turns translucent over it. */
  backdrop?: ReactNode;
  children: ReactNode;
};

/**
 * A card that is a window onto one of the site's pages: the site's navbar with the page's link
 * underlined, and the page's content below it.
 */
export function PageWindow({ page, backdrop, children }: WindowProps) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        display: "flex",
        overflow: "hidden",
        backgroundColor: WINDOW_COLORS.background,
        color: WINDOW_COLORS.text,
        fontFamily: OG_CARD_FONTS.body,
      }}
    >
      {backdrop}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: "100%",
          height: NAVBAR_HEIGHT,
          display: "flex",
          alignItems: "center",
          gap: 26,
          padding: `0 ${WINDOW_CONTENT.left}px`,
          backgroundColor:
            backdrop === undefined
              ? WINDOW_COLORS.background
              : withAlpha(WINDOW_COLORS.background, 0.55),
        }}
      >
        <div style={{ width: 100, height: 60, display: "flex", flexShrink: 0 }}>
          <LogoSVG colors="brand" />
        </div>
        <div style={{ display: "flex", height: NAVBAR_HEIGHT }}>
          {LINKS.map((link) => (
            <div
              key={link.page}
              style={{
                position: "relative",
                height: NAVBAR_HEIGHT,
                padding: "0 19px",
                display: "flex",
                alignItems: "center",
                fontSize: 30,
                fontWeight: 500,
                color:
                  link.page === page ? WINDOW_COLORS.text : WINDOW_COLORS.muted,
              }}
            >
              {link.label().toLowerCase()}
              {link.page === page && (
                <div
                  style={{
                    position: "absolute",
                    left: 19,
                    right: 19,
                    bottom: 0,
                    height: 5,
                    backgroundColor: "#7c3aed",
                  }}
                />
              )}
            </div>
          ))}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: NAVBAR_HEIGHT - 2,
          width: "100%",
          height: 2,
          backgroundColor: WINDOW_COLORS.border,
        }}
      />
      {children}
    </div>
  );
}

/**
 * The bordered list a page's rows sit in, under the navbar.
 */
export function WindowList(props: {
  background?: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        position: "absolute",
        ...WINDOW_CONTENT,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        borderRadius: 14,
        border: `2px solid ${WINDOW_COLORS.border}`,
        backgroundColor: props.background ?? WINDOW_COLORS.panel,
      }}
    >
      {props.children}
    </div>
  );
}

type RowProps = {
  image: string | null;
  title: string;
  /** kstDays() of the run. */
  dates: string;
  last: boolean;
  /** Pinned to the row's end, beside the title. */
  children: ReactNode;
};

/**
 * One row of the events or gravity list: the square image, the title cut short to fit, the run's
 * days under it, and the row's badges at its end.
 */
export function WindowRow({ image, title, dates, last, children }: RowProps) {
  const picture = { width: 90, height: 90, flexShrink: 0, borderRadius: 8 };
  return (
    <div
      style={{
        height: 118,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 24,
        padding: "0 24px",
        borderBottom: last ? undefined : `2px solid ${WINDOW_COLORS.rule}`,
      }}
    >
      {image === null ? (
        <div style={{ ...picture, backgroundColor: WINDOW_COLORS.secondary }} />
      ) : (
        <img src={image} style={{ ...picture, objectFit: "cover" }} />
      )}
      <div
        style={{
          flexGrow: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <div
          style={{
            fontSize: 32,
            fontWeight: 600,
            lineHeight: 1.1,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {title}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 28,
            lineHeight: 1.2,
            color: WINDOW_COLORS.muted,
            whiteSpace: "nowrap",
          }}
        >
          <IconCalendarEvent size={28} stroke={2} color={WINDOW_COLORS.muted} />
          {dates}
        </div>
      </div>
      {children}
    </div>
  );
}

/**
 * A square-cornered tag in the site's badge shape, such as an event's type or a listing's.
 */
export function WindowTag(props: {
  color: string;
  background: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        height: 44,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "0 14px",
        borderRadius: 8,
        fontSize: 28,
        fontWeight: 600,
        whiteSpace: "nowrap",
        color: props.color,
        backgroundColor: props.background,
      }}
    >
      {props.children}
    </div>
  );
}
