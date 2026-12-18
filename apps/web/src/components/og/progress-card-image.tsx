import { LogoSVG } from "@/components/logo";
import { withAlpha } from "@/lib/universal/colour";
import { OG_CARD_FONTS } from "@/lib/universal/og-card";
import {
  backdropBase,
  figureSize,
  memberFigures,
  onDark,
  podiumSpots,
  ringOutline,
} from "@/lib/universal/progress-card";
import type {
  MemberPill,
  PodiumSpot,
  ProgressCard,
  ProgressCardProfile,
} from "@/lib/universal/progress-card";
import type { CSSProperties, ReactNode } from "react";

const BACKGROUND = "#141519";
const LABEL = "#c9cad1";

/**
 * Dark ground under a pill's tinted fill, so it reads the same on any backdrop.
 */
const PILL_UNDERLAY = "rgba(20, 21, 25, 0.85)";

type Props = {
  card: ProgressCard;
};

/**
 * The 1200×630 OpenGraph card for a profile's progress, rendered to an image
 * by takumi rather than in the browser: one member's standing, or the members
 * the profile has completed the most of as a podium.
 */
export default function ProgressCardImage({ card }: Props) {
  const lead = card.kind === "member" ? card.member : card.members[0];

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
      {/* the lead member's photo, blurred and multiplied over their colour */}
      {lead !== undefined && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: backdropBase(lead.color),
          }}
        />
      )}
      {lead !== undefined && lead.photo !== null && (
        <img
          src={lead.photo}
          style={{
            position: "absolute",
            ...(card.kind === "member"
              ? { left: 420, top: -260, width: 1100, height: 1100 }
              : { left: -100, top: -300, width: 1400, height: 1400 }),
            objectFit: "cover",
            filter: "blur(60px)",
            opacity: 0.9,
            mixBlendMode: "multiply",
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage:
            card.kind === "member"
              ? `linear-gradient(90deg, ${withAlpha(BACKGROUND, 0.94)} 0%, ${withAlpha(BACKGROUND, 0.8)} 42%, ${withAlpha(BACKGROUND, 0.2)} 75%, ${withAlpha(BACKGROUND, 0.05)} 100%)`
              : `linear-gradient(180deg, ${withAlpha(BACKGROUND, 0.7)} 0%, ${withAlpha(BACKGROUND, 0.35)} 40%, ${withAlpha(BACKGROUND, 0.92)} 100%)`,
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
      <ProfileName profile={card.profile} />

      {card.kind === "member" ? (
        <MemberProgress card={card} />
      ) : (
        <Overview card={card} />
      )}
    </div>
  );
}

/**
 * The profile as the site writes account names in trade contexts: "@" and the
 * username, or the shortened address set in mono.
 */
function ProfileName({ profile }: { profile: ProgressCardProfile }) {
  return (
    <div
      style={{
        position: "absolute",
        left: 148,
        top: 40,
        height: 48,
        maxWidth: 600,
        display: "flex",
        alignItems: "center",
        fontFamily: profile.isAddress ? OG_CARD_FONTS.mono : OG_CARD_FONTS.body,
        fontSize: 30,
        fontWeight: 700,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      @{profile.name}
    </div>
  );
}

function MemberProgress({
  card,
}: {
  card: Extract<ProgressCard, { kind: "member" }>;
}) {
  const figures = memberFigures(card);
  const ink = onDark(card.member.color);

  return (
    <>
      <div
        style={{
          position: "absolute",
          left: 48,
          top: 128,
          width: 660,
          height: 454,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 16,
            whiteSpace: "nowrap",
          }}
        >
          <Display size={40} style={{ color: ink }}>
            {card.member.name}
          </Display>
          <div style={{ fontSize: 30, fontWeight: 600, color: LABEL }}>
            progress
          </div>
        </div>

        <div
          style={{
            flexGrow: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 14,
          }}
        >
          <Display
            size={figureSize(figures.figure)}
            style={{
              lineHeight: 0.9,
              textShadow: "0 4px 24px rgba(0, 0, 0, 0.35)",
            }}
          >
            {figures.figure}
          </Display>
          <div
            style={{
              fontSize: 32,
              fontWeight: 500,
              lineHeight: 1.2,
              color: "#dcdde3",
            }}
          >
            {figures.caption}
          </div>
        </div>

        <div style={{ display: "flex", gap: 12, height: 50 }}>
          {figures.pills.map((pill) => (
            <Pill key={pill.kind} pill={pill} color={ink} />
          ))}
        </div>
      </div>

      <Portrait
        member={card.member}
        size={408}
        ring={10}
        style={{
          left: 744,
          top: 104,
          boxShadow: `0 0 0 3px ${ringOutline(card.member.color, 0.5)}, 0 24px 60px rgba(0, 0, 0, 0.5)`,
        }}
      />
      {card.artist.logo !== null && (
        <div
          style={{
            position: "absolute",
            left: 1040,
            top: 410,
            width: 104,
            height: 104,
            boxSizing: "border-box",
            borderRadius: 52,
            border: `6px solid ${BACKGROUND}`,
            backgroundColor: "#ffffff",
            overflow: "hidden",
            display: "flex",
          }}
        >
          <img
            src={card.artist.logo}
            style={{ width: 92, height: 92, objectFit: "cover" }}
          />
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: 744,
          top: 540,
          width: 408,
          display: "flex",
          justifyContent: "center",
          fontSize: 28,
          fontWeight: 700,
          color: "#e4e5ea",
          whiteSpace: "nowrap",
        }}
      >
        {card.artist.name}
      </div>
    </>
  );
}

/**
 * The count collected in the member's colour, or the completion in white,
 * each over the platform's pill fill.
 */
function Pill({ pill, color }: { pill: MemberPill; color: string }) {
  return (
    <div
      style={{
        fontSize: 28,
        fontWeight: 700,
        lineHeight: 1,
        padding: "9px 20px",
        borderRadius: 999,
        whiteSpace: "nowrap",
        ...(pill.kind === "collected"
          ? {
              color,
              border: `2px solid ${withAlpha(color, 0.5)}`,
              backgroundColor: PILL_UNDERLAY,
              backgroundImage: `linear-gradient(${withAlpha(color, 0.2)}, ${withAlpha(color, 0.2)})`,
            }
          : {
              color: "#f1f2f5",
              border: "2px solid rgba(255, 255, 255, 0.28)",
              backgroundColor: "rgba(20, 21, 25, 0.7)",
            }),
      }}
    >
      {pill.text}
    </div>
  );
}

function Overview({
  card,
}: {
  card: Extract<ProgressCard, { kind: "overview" }>;
}) {
  return (
    <>
      <div
        style={{
          position: "absolute",
          right: 48,
          top: 34,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 4,
        }}
      >
        <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1 }}>
          {plural(card.objekts, "objekt")}
        </div>
        <div
          style={{
            fontSize: 26,
            fontWeight: 500,
            lineHeight: 1.2,
            color: LABEL,
          }}
        >
          {plural(card.collections, "collection")}
        </div>
      </div>

      {card.members.length === 0 ? (
        // a profile with no members' objekts gets a faint ring where the podium stands
        <div
          style={{
            position: "absolute",
            left: 460,
            top: 160,
            width: 280,
            height: 280,
            borderRadius: 140,
            border: "2px solid rgba(255, 255, 255, 0.12)",
          }}
        />
      ) : (
        podiumSpots(card.members).map((spot) => (
          <Podium key={spot.member.name} spot={spot} />
        ))
      )}
    </>
  );
}

function Podium({ spot }: { spot: PodiumSpot }) {
  const { member } = spot;
  const ink = onDark(member.color);

  return (
    <>
      <Portrait
        member={member}
        size={spot.size}
        ring={spot.ring}
        style={{
          left: spot.center - spot.size / 2,
          top: spot.bottom - spot.size,
          boxShadow: `0 0 0 2px ${ringOutline(member.color, 0.6)}, 0 16px 40px rgba(0, 0, 0, 0.5)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: spot.center - 110,
          top: spot.bottom + 18,
          width: 220,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Display size={spot.nameSize} style={{ color: ink }}>
          {member.name}
        </Display>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            whiteSpace: "nowrap",
          }}
        >
          <span
            style={{ fontSize: spot.countSize, fontWeight: 800, lineHeight: 1 }}
          >
            {(member.completion?.owned ?? member.objekts).toLocaleString(
              "en-US",
            )}
          </span>
          <span
            style={{
              fontSize: 26,
              fontWeight: 600,
              lineHeight: 1,
              color: "#b9bbc3",
            }}
          >
            {member.completion === null
              ? member.objekts === 1
                ? "objekt"
                : "objekts"
              : `/ ${member.completion.total.toLocaleString("en-US")}`}
          </span>
        </div>
      </div>
    </>
  );
}

/**
 * A member's photo in a ring of their colour, or the ring alone when the
 * photo failed to download.
 */
function Portrait({
  member,
  size,
  ring,
  style,
}: {
  member: { name: string; color: string; photo: string | null };
  size: number;
  ring: number;
  style: CSSProperties;
}) {
  return (
    <div
      style={{
        position: "absolute",
        width: size,
        height: size,
        boxSizing: "border-box",
        borderRadius: size / 2,
        border: `${ring}px solid ${onDark(member.color)}`,
        backgroundColor: BACKGROUND,
        overflow: "hidden",
        display: "flex",
        ...style,
      }}
    >
      {member.photo !== null && (
        <img
          src={member.photo}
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
 * Text in the display face, set in capitals on one line.
 */
function Display({
  size,
  style,
  children,
}: {
  size: number;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        fontFamily: OG_CARD_FONTS.display,
        // matches Halvar Breit Bold for glyphs drawn by a fallback font
        fontWeight: 700,
        fontSize: size,
        lineHeight: 1,
        textTransform: "uppercase",
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function plural(count: number, noun: string) {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}
