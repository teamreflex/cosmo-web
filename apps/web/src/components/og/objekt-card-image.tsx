import { LogoSVG } from "@/components/logo";
import { IdnttWordmark } from "@/components/objekt/artist-logo";
import { getVariantBack } from "@/components/objekt/variant-gradients";
import { luminance, withAlpha } from "@/lib/universal/colour";
import { objektNameSize, PANEL_WIDTH, seasonParts } from "@/lib/universal/objekt-card";
import type { ObjektCard, ObjektCardBack } from "@/lib/universal/objekt-card";
import { objektSignatures } from "@/lib/universal/objekt-signature";
import { OBJEKT_ASPECT, OBJEKT_RADIUS, OG_CARD_FONTS } from "@/lib/universal/og-card";
import { hasTrebleClef } from "@/lib/universal/seasons";
import { toUiArtist } from "@apollo/cosmo/types/common";
import type { CSSProperties, ReactNode } from "react";
import artmsWordmark from "../../../public/objekt-back/artms-wordmark.png?inline";
import triplesClef from "../../../public/objekt-back/triples-clef.png?inline";
import triplesCube from "../../../public/objekt-back/triples-cube.png?inline";

const signatures = import.meta.glob<string>("../../../public/objekt-back/signatures/*.svg", {
  eager: true,
  query: "?inline",
  import: "default",
});

const BACKGROUND = "#141519";
const CARD_SHADOW = "0 18px 40px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.4)";

const OBJEKT_WIDTH = 349;
const OBJEKT_HEIGHT = Math.round(OBJEKT_WIDTH * OBJEKT_ASPECT);

/**
 * Where the card sits on an exported back image, in shares of the image's width: flush left, under
 * a white margin and short of the right edge. ObjektBack draws its recreation on the same grid.
 */
const BACK_PANEL = { top: 0.09049, width: 0.90859, height: 1.36473 };

/**
 * The back image scaled so its card fills the back's height, centred across its width.
 */
const BACK_IMAGE_WIDTH = OBJEKT_HEIGHT / BACK_PANEL.height;
const BACK_IMAGE = {
  left: (OBJEKT_WIDTH - BACK_IMAGE_WIDTH * BACK_PANEL.width) / 2,
  top: -BACK_IMAGE_WIDTH * BACK_PANEL.top,
  width: BACK_IMAGE_WIDTH,
  height: BACK_IMAGE_WIDTH * OBJEKT_ASPECT,
};

const LABEL: CSSProperties = {
  fontSize: 26,
  lineHeight: "34px",
  fontWeight: 500,
  opacity: 0.78,
  whiteSpace: "nowrap",
};

const VALUE: CSSProperties = {
  fontSize: 44,
  lineHeight: "52px",
  fontWeight: 700,
  whiteSpace: "nowrap",
};

type Props = {
  card: ObjektCard;
};

/**
 * The 1200×630 OpenGraph card for a collection, rendered to an image by takumi rather than in the
 * browser: the objekt turned over, its front on the dark ground with the back peeking out behind
 * it, and a panel in the card's colour set like the printed back.
 */
export default function ObjektCardImage({ card }: Props) {
  const rule = withAlpha(card.ink, 0.5);
  const season = seasonParts(card.season);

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
      {card.front !== null && (
        <img
          src={card.front}
          style={{
            position: "absolute",
            left: -80,
            top: -120,
            width: 640,
            height: 870,
            objectFit: "cover",
            filter: "blur(44px)",
            opacity: 0.5,
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 480,
          height: 630,
          backgroundColor: withAlpha(BACKGROUND, 0.35),
        }}
      />

      <div
        style={{
          position: "absolute",
          left: 22,
          top: 50,
          width: OBJEKT_WIDTH,
          height: OBJEKT_HEIGHT,
          display: "flex",
          overflow: "hidden",
          borderRadius: OBJEKT_WIDTH * OBJEKT_RADIUS,
          transform: "rotate(-7deg)",
          boxShadow: "0 14px 34px rgba(0, 0, 0, 0.5)",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: BACK_IMAGE.left,
            top: BACK_IMAGE.top,
            width: BACK_IMAGE.width,
            height: BACK_IMAGE.height,
            display: "flex",
          }}
        >
          {card.back.image === null ? (
            <RecreatedBack back={card.back} background={card.background} ink={card.ink} />
          ) : (
            <img src={card.back.image} style={{ width: "100%", height: "100%" }} />
          )}
        </div>
      </div>
      {card.front === null ? (
        <div
          style={{
            position: "absolute",
            left: 104,
            top: 45,
            width: OBJEKT_WIDTH,
            height: OBJEKT_HEIGHT,
            borderRadius: OBJEKT_WIDTH * OBJEKT_RADIUS,
            backgroundColor: card.background,
            boxShadow: CARD_SHADOW,
          }}
        />
      ) : (
        <img
          src={card.front}
          style={{
            position: "absolute",
            left: 104,
            top: 45,
            width: OBJEKT_WIDTH,
            height: OBJEKT_HEIGHT,
            borderRadius: OBJEKT_WIDTH * OBJEKT_RADIUS,
            boxShadow: CARD_SHADOW,
          }}
        />
      )}

      <div
        style={{
          position: "absolute",
          left: 480,
          top: 0,
          width: 720,
          height: 630,
          backgroundColor: card.background,
        }}
      />
      {/* a seam where a near-black panel would otherwise run into the dark ground */}
      {luminance(card.background) < 0.02 && (
        <div
          style={{
            position: "absolute",
            left: 480,
            top: 0,
            width: 2,
            height: 630,
            backgroundColor: "rgba(255, 255, 255, 0.18)",
          }}
        />
      )}

      <div
        style={{
          position: "absolute",
          left: 536,
          top: 34,
          width: PANEL_WIDTH,
          height: 60,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          color: card.ink,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {card.artist.logo !== null && (
            <img
              src={card.artist.logo}
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                objectFit: "cover",
                border: `2px solid ${rule}`,
              }}
            />
          )}
          <div style={{ fontSize: 30, fontWeight: 700 }}>{card.artist.name}</div>
        </div>
        <div style={{ width: 100, height: 60, display: "flex" }}>
          <LogoSVG colors={{ ink: card.ink, eyes: card.background }} />
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          left: 536,
          top: 120,
          width: PANEL_WIDTH,
          height: 482,
          display: "flex",
          flexDirection: "column",
          color: card.ink,
        }}
      >
        <Band rule={rule}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={LABEL}>{card.nameLabel}</div>
            <div
              style={{
                height: 74,
                display: "flex",
                alignItems: "center",
                fontFamily: OG_CARD_FONTS.display,
                fontSize: objektNameSize(card.name),
                fontWeight: 700,
                lineHeight: 1,
                textTransform: "uppercase",
                whiteSpace: "nowrap",
              }}
            >
              {card.name}
            </div>
          </div>
        </Band>
        <Band rule={rule}>
          <Cell label="class">
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 10,
                whiteSpace: "nowrap",
              }}
            >
              <span style={VALUE}>{card.class}</span>
              {card.edition !== null && (
                <span style={{ fontSize: 28, fontWeight: 600, opacity: 0.78 }}>
                  {`${card.edition} ed.`}
                </span>
              )}
            </div>
          </Cell>
          <Cell label="season">
            <div style={{ ...VALUE, display: "flex" }}>
              {season.word}
              <span style={{ opacity: 0.45 }}>{season.number}</span>
            </div>
          </Cell>
        </Band>
        <Band rule={rule} last>
          <Cell label="type">
            <div style={VALUE}>{card.type}</div>
          </Cell>
          <Cell label={card.copiesLabel}>
            <div
              style={{
                height: 52,
                display: "flex",
                alignItems: "center",
                gap: 14,
              }}
            >
              <span style={VALUE}>{card.copies}</span>
              {card.unobtainable && (
                <span
                  style={{
                    height: 40,
                    padding: "0 16px",
                    borderRadius: 999,
                    border: `2px solid ${card.ink}`,
                    display: "flex",
                    alignItems: "center",
                    fontSize: 26,
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                  }}
                >
                  unobtainable
                </span>
              )}
            </div>
          </Cell>
        </Band>
      </div>
    </div>
  );
}

/**
 * One of the panel's three equal bands, ruled above, and below as well for the last.
 */
function Band({
  rule,
  last = false,
  children,
}: {
  rule: string;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        height: last ? 162 : 160,
        boxSizing: "border-box",
        borderTop: `2px solid ${rule}`,
        borderBottom: last ? `2px solid ${rule}` : undefined,
        paddingTop: 10,
        display: "flex",
      }}
    >
      {children}
    </div>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      style={{
        width: PANEL_WIDTH / 2,
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={LABEL}>{label}</div>
      {children}
    </div>
  );
}

/**
 * The platform's recreated back (ObjektBack) for a collection without a back image, ported to
 * pixels: positions and sizes are ObjektBack's, in hundredths of the image's width.
 */
function RecreatedBack({
  back,
  background,
  ink,
}: {
  back: ObjektCardBack;
  background: string;
  ink: string;
}) {
  const unit = (share: number) => (share * BACK_IMAGE.width) / 100;
  const artist = toUiArtist(back.artist);
  const season = /^(.*?)(\d+)$/.exec(back.season);
  const mask = (src: string): CSSProperties => ({
    backgroundColor: ink,
    maskImage: `url("${src}")`,
    maskSize: "contain",
    maskRepeat: "no-repeat",
  });
  const place = (top: number, left: number, style: CSSProperties = {}): CSSProperties => ({
    position: "absolute",
    top: unit(top),
    left: unit(left),
    display: "flex",
    ...style,
  });
  const rule = (top: number) => (
    <div
      style={place(top, 5.448, {
        width: unit(70.914),
        height: unit(0.222),
        backgroundColor: ink,
      })}
    />
  );
  const label = (top: number, text: string) => (
    <div style={place(top, 5.078, { fontSize: unit(3.832) })}>{text}</div>
  );
  const value = (top: number, content: ReactNode) => (
    <div style={place(top, 4.524, { fontSize: unit(11.357), fontWeight: 500 })}>{content}</div>
  );
  // down the right edge, reading top to bottom
  const edge = (top: number, left: number, style: CSSProperties) =>
    place(top, left, {
      transform: "rotate(90deg)",
      transformOrigin: "top left",
      ...style,
    });

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        backgroundColor: "#ffffff",
        color: ink,
        fontFamily: OG_CARD_FONTS.objekt,
        lineHeight: 1,
        whiteSpace: "nowrap",
      }}
    >
      <div
        style={place(9.049, 0, {
          width: unit(90.859),
          height: unit(136.473),
          borderTopRightRadius: unit(2.77),
          borderBottomRightRadius: unit(2.77),
          background: getVariantBack(back) ?? background,
        })}
      />

      {artist === "tripleS" &&
        (hasTrebleClef(back.season) ? (
          <div
            style={place(13.573, 4.894, {
              width: unit(9.695),
              height: unit(15.605),
              ...mask(triplesClef),
            })}
          />
        ) : (
          <div
            style={place(13.573, 4.894, {
              width: unit(10.157),
              height: unit(11.542),
              ...mask(triplesCube),
            })}
          />
        ))}
      {artist === "artms" && (
        <div
          style={place(13.573, 4.894, {
            width: unit(31.117),
            height: unit(5.448),
            ...mask(artmsWordmark),
          })}
        />
      )}
      {artist === "idntt" && (
        <div
          style={place(14.22, 5.54, {
            width: unit(12.373),
            height: unit(4.399),
          })}
        >
          <IdnttWordmark />
        </div>
      )}

      {rule(32.964)}
      {label(33.846, artist === "idntt" && back.class === "Unit" ? "UNIT" : "NAME")}
      {value(39.215, back.member)}

      {rule(53.324)}
      {label(54.16, artist === "idntt" ? "TYPE" : "CLASS")}
      {value(59.252, back.class)}

      {rule(73.684)}
      {label(74.474, "SEASON")}
      {value(
        79.843,
        season === null ? (
          back.season
        ) : (
          <>
            {season[1]}
            <span
              style={{
                marginLeft: artist === "idntt" ? "0.22em" : undefined,
                WebkitTextFillColor: "transparent",
                WebkitTextStroke: `${unit(0.203)}px ${ink}`,
              }}
            >
              {season[2]}
            </span>
          </>
        ),
      )}

      {/* the signature, then the white square the QR code is printed in, which covers its end */}
      {objektSignatures(back).map(({ file, top, left, width, height }) => {
        const src = signatures[`../../../public/objekt-back/signatures/${file}`];
        return (
          src !== undefined && (
            <div
              key={file}
              style={place(top, left, { width: unit(width), height: unit(height), ...mask(src) })}
            />
          )
        );
      })}
      {rule(94.044)}
      <div
        style={place(94.044, 47.23, {
          width: unit(0.222),
          height: unit(29.077),
          backgroundColor: ink,
        })}
      />
      <div
        style={place(94.266, 47.452, {
          width: unit(28.91),
          height: unit(28.633),
          backgroundColor: "#ffffff",
        })}
      />
      {rule(122.899)}

      <div
        style={place(137.292, 5.079, {
          fontSize: unit(3.047),
          letterSpacing: "0.025em",
        })}
      >
        ℗&amp;© MODHAUS. All Rights Reserved.
      </div>

      <div style={edge(13.481, 88.004, { fontSize: unit(5.079), fontWeight: 700 })}>
        {back.member}
      </div>
      {artist === "tripleS" && (
        <div
          style={edge(124.007, 88.004, {
            fontSize: unit(5.079),
            fontWeight: 700,
            letterSpacing: "0.025em",
          })}
        >
          tripleS
        </div>
      )}
      {artist === "artms" && (
        <div
          style={edge(117.36, 87.488, {
            width: unit(23.555),
            height: unit(4.127),
            ...mask(artmsWordmark),
          })}
        />
      )}
      {artist === "idntt" && (
        <div
          style={edge(129.363, 87.211, {
            width: unit(11.08),
            height: unit(3.94),
          })}
        >
          <IdnttWordmark />
        </div>
      )}
    </div>
  );
}
