import type { ListingType } from "@apollo/trades/listing";
import { formatSerial } from "@apollo/util";
import { fromHsl, toHsl, withAlpha } from "./colour";
import { bodyWidth, fitDisplay, OBJEKT_ASPECT } from "./og-card";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const LISTING_CARD_VERSION = 1;

/**
 * Image path for a market listing's OpenGraph card.
 */
export function listingCardPath(id: string) {
  return `/api/og/listing/${id}?v=${LISTING_CARD_VERSION}`;
}

/**
 * Most pictures one fan draws; the rest are counted on a "+N" pill.
 */
export const FAN_CARDS = 3;

/**
 * The site's badge colour for each listing type.
 */
export const LISTING_TYPE_COLORS = {
  trade: "#14b8a6",
  sell: "#f59e0b",
  buy: "#0ea5e9",
} satisfies Record<ListingType, string>;

export type CardObjekt = {
  name: string;
  image: string | null;
  /**
   * `#rrggbb`, the objekt's frame colour.
   * Null when the indexer doesn't know its collection or its colour can't be read.
   */
  frame: string | null;
};

/**
 * One range of a range row, pictured as the site pictures a range: the one
 * member's photo and colour, else the one artist's logo, else neither.
 */
export type CardRange = {
  picture: string | null;
  color: string | null;
  /** The members it narrows to, else its artists, "SeoYeon / HyeRin". */
  lead: string | null;
  /** Its season in the season's colour, or how many seasons, "3 seasons"; null for any season. */
  season: { text: string; color: string | null } | null;
  /** Its numbers, classes and on/offline values, a line per column, "First / Double". */
  details: string[];
};

export type CardWant =
  | { kind: "exact"; count: number; objekt: CardObjekt }
  | { kind: "choice"; count: number; objekts: CardObjekt[] }
  | { kind: "range"; count: number; ranges: CardRange[] };

/**
 * A payment as the card words it, in its own currency.
 */
export type CardPrice = {
  /** "$3.00", or "Make an offer" without an asking price. */
  amount: string;
  /** Whether `amount` is a price, rather than words. */
  priced: boolean;
  /** What its tile says under the amount: "each", "open to offers", "up to 3". */
  lines: string[];
  /** The payment as one phrase beside objekts, "$3.00 · open to offers", or "your offer". */
  beside: string;
};

/**
 * One option of what the listing asks for, with the claimer's payment it
 * prices, if any.
 */
export type CardOption = { wants: CardWant[]; price: CardPrice | null };

export type CardOffering =
  | {
      kind: "objekts";
      /** The first FAN_CARDS objekts drawn, of `count`. */
      objekts: CardObjekt[];
      count: number;
      /** The lone objekt's serial. */
      serial: number | null;
      /** How many of them one trade takes, when that is fewer than all of them. */
      unit: number | null;
      /** The poster's payment on top of their objekts, "$5.00". */
      payment: string | null;
    }
  | { kind: "buy"; price: CardPrice };

export type CardPoster =
  | { kind: "user" | "address"; name: string; rating: string | null }
  | { kind: "deleted"; name: string };

export type ListingCard = {
  types: { type: ListingType; label: string }[];
  poster: CardPoster;
  offering: CardOffering;
  /** One to three options, of which the claimer gives one. */
  options: CardOption[];
  /** How many objekts one trade swaps on each side, when the pill shows a ratio. */
  ratio: { give: number; get: number } | null;
};

/**
 * What the offering label says after "offering": how many of the pool one
 * trade takes, "any 2 of 6", that it takes them all, "all 2", or the lone
 * objekt's name. A buy listing's tile says it all.
 */
export function offeringQualifier(offering: CardOffering) {
  if (offering.kind === "buy") return null;
  if (offering.unit !== null) {
    return `any ${offering.unit} of ${offering.count}`;
  }
  if (offering.count > 1) return `all ${offering.count}`;
  return offering.objekts[0]?.name ?? null;
}

/**
 * What the asking label says after "asking": how many options the claimer
 * picks from, "one of 2", or for one option its lone row's objekt name, how
 * many of an "any of" row's collections it takes ("any one of 4" in the
 * site's words, `anyOneOf`), or how many objekts several rows ask for, "all
 * 7". A lone range or price says it on its tile.
 */
export function askingQualifier(options: CardOption[], anyOneOf: string) {
  const [first] = options;
  if (first === undefined) return null;
  if (options.length > 1) return `one of ${options.length}`;
  const [only] = first.wants;
  if (only === undefined) return null;
  if (first.wants.length > 1) {
    return `all ${first.wants.reduce((sum, want) => sum + want.count, 0)}`;
  }
  switch (only.kind) {
    case "exact":
      return only.objekt.name;
    case "choice":
      return only.count === 1
        ? `${anyOneOf} ${only.objekts.length}`
        : `any ${only.count} of ${only.objekts.length}`;
    case "range":
      return null;
  }
}

type Box = { x: number; y: number; w: number; h: number };

/**
 * Where each side's pictures sit, under its label and either side of the
 * seam at 600.
 */
const OFFERING_BOX: Box = { x: 52, y: 172, w: 476, h: 424 };
const ASKING_BOX: Box = { x: 672, y: 172, w: 476, h: 424 };

/**
 * Centre of the arrow or ratio pill between the sides, the middle of the
 * sides' boxes.
 */
export const SWAP_CENTER = { x: 600, y: OFFERING_BOX.y + OFFERING_BOX.h / 2 };

/**
 * Space between two options, and between a range row's ranges, that an "or"
 * pill sits in. Three options sit closer, the pills overlapping them a
 * little, to leave each its width.
 */
const GAP = 64;
const THREE_GAP = 56;

/**
 * Space under a side's or an option's pictures for a payment beside them
 * that its label can't hold.
 */
const PRICE_ROOM = 60;

/**
 * Smallest range tile, under which a box holds one fewer column or row of
 * them. A box narrower than one shows the range as a card in a fan instead.
 */
const RANGE_MIN = { w: 180, h: 170 };

/**
 * Width under which a fan draws one card, as each of three options gets, so
 * the card stays large enough to make out.
 */
const NARROW = 150;

export type CardPicture =
  { kind: "objekt"; objekt: CardObjekt } | { kind: "range"; range: CardRange };

export type FanCard = Box & { picture: CardPicture; rotate: number };

export type MoneyTile = Box & {
  head: string;
  /** `#rrggbb` of its head and edge. */
  tone: string;
  amount: string;
  /** A price in the display face, or words in the body face, wrapping between them. */
  face: "display" | "body";
  size: number;
  /** Space either side of the amount. */
  inset: number;
  lines: string[];
};

/**
 * A range tile: `compact` in a short box, with a smaller picture and its
 * values on two lines.
 */
export type RangeTile = Box & { range: CardRange; compact: boolean };

/**
 * A pill over the pictures: a count of what isn't drawn ("+17") or "or" in
 * the body face, a serial or copies ("#01204", "×20") in mono, or a payment
 * beside the pictures. `x` is its centre or its end.
 */
export type CardPill = {
  text: string;
  tone: "plain" | "mono" | "money";
  x: number;
  y: number;
  align: "center" | "end";
};

/**
 * A side's label: its word, what the side holds, and a payment added to it.
 */
export type CardLabel = {
  word: string;
  qualifier: string | null;
  payment: string | null;
  x: number;
  width: number;
};

export type CardScene = {
  labels: [CardLabel, CardLabel];
  fans: FanCard[];
  money: MoneyTile[];
  ranges: RangeTile[];
  pills: CardPill[];
};

const BUY_TONE = "#0ea5e9";
export const PRICE_TONE = "#f59e0b";

/**
 * Sizes the label and pills are set at, which fitting them reads.
 */
export const LABEL_SIZE = 30;
export const LABEL_GAP = 12;
export const MONEY_PILL = { size: 28, padding: 16, height: 44 };
export const PILL = { size: 30, padding: 16, border: 2, height: 48 };

/**
 * The poster's line in the header: the width it may take on its side of the seam, the gap before
 * the rating, the rating's size, and the largest and smallest sizes its name is set at.
 */
export const POSTER = {
  width: 528,
  gap: 14,
  rating: 28,
  name: 30,
  minName: 26,
};

/**
 * Size of the poster's name as the card prints it: the largest at which it and the rating stay on
 * their side of the seam. A name too long at the smallest size is cut with an ellipsis.
 */
export function posterNameSize(name: string, rating: string | null) {
  return Math.min(
    POSTER.name,
    Math.max(
      POSTER.minName,
      Math.floor(
        (POSTER.width -
          (rating === null
            ? 0
            : POSTER.gap + bodyWidth(rating) * POSTER.rating)) /
          bodyWidth(name),
      ),
    ),
  );
}

/**
 * Lay a side's pictures out as the design fans them: up to FAN_CARDS cards
 * leaning apart, the middle of three on top, as large as the box allows,
 * or one card in a narrow box.
 */
function placeFan(
  pictures: readonly CardPicture[],
  box: Box,
  side: "give" | "get",
  scene: CardScene,
) {
  const shown = pictures.slice(0, box.w < NARROW ? 1 : FAN_CARDS);
  const n = shown.length;
  const step = box.w < 300 ? 0.36 : n === 3 ? 0.52 : 0.6;
  const w = Math.min(
    (n === 1 ? 400 : n === 2 ? 380 : 360) / OBJEKT_ASPECT,
    box.w / (1 + step * (n - 1)),
    (box.h - 24) / OBJEKT_ASPECT,
  );
  const h = w * OBJEKT_ASPECT;
  const span = w * (1 + step * (n - 1));
  const left = box.x + (box.w - span) / 2;
  const top = box.y + (box.h - h) / 2;
  const rotations =
    n === 1 ? [side === "give" ? 3 : -3] : n === 2 ? [-5, 5] : [-8, 0, 8];
  const drops = n === 3 ? [16, 0, 16] : [0, 0];
  for (const index of n === 3 ? [0, 2, 1] : shown.keys()) {
    const picture = shown[index];
    if (picture === undefined) continue;
    scene.fans.push({
      picture,
      x: left + index * w * step,
      y: top + (drops[index] ?? 0),
      w,
      h,
      rotate: rotations[index] ?? 0,
    });
  }
  return {
    shown: n,
    /** where a pill counting the rest sits, at the fan's bottom right */
    more: { x: left + span - 8, y: top + h - 30 },
    /** where a pill under the first card sits */
    under: { x: left + w / 2, y: top + h - 26 },
  };
}

function placeMoney(
  box: Box,
  head: string,
  tone: string,
  price: CardPrice,
  scene: CardScene,
) {
  const w = Math.min(380, box.w);
  const h = Math.min(260, box.h);
  scene.money.push({
    x: box.x + (box.w - w) / 2,
    y: box.y + (box.h - h) / 2,
    w,
    h,
    head,
    tone,
    amount: price.amount,
    ...amountFace(price, w),
    lines: price.lines,
  });
}

/**
 * A price in the display face as large as fits a tile `width` wide, down to
 * 30px; under that, and for words, the body face on narrower margins, sized
 * to its longest word so it wraps between words.
 */
function amountFace(
  price: CardPrice,
  width: number,
): Pick<MoneyTile, "face" | "size" | "inset"> {
  const display = fitDisplay(price.amount, 76, width - 48);
  if (price.priced && display >= 30) {
    return { face: "display", size: display, inset: 24 };
  }
  const longest = Math.max(...price.amount.split(" ").map(bodyWidth));
  return {
    face: "body",
    size: Math.min(44, Math.floor((width - 24) / longest)),
    inset: 12,
  };
}

/**
 * Lay a range row out as tiles, one per range with "or" between them: a
 * lone range as one tall tile, two side by side, more in a grid of compact
 * tiles. A box too small for them all shows what fits and counts the rest.
 */
function placeRanges(
  want: Extract<CardWant, { kind: "range" }>,
  box: Box,
  scene: CardScene,
) {
  const k = want.ranges.length;
  const columns = box.w >= RANGE_MIN.w * 2 + GAP ? 2 : 1;
  const rows = box.h >= RANGE_MIN.h * 2 + GAP ? 2 : 1;
  const shown = Math.min(k, columns * rows);
  const across = Math.min(columns, shown);
  const down = Math.ceil(shown / across);
  const w =
    shown === 1 ? Math.min(300, box.w) : (box.w - GAP * (across - 1)) / across;
  const h =
    down === 1
      ? Math.min(shown === 1 ? 380 : 360, box.h)
      : (box.h - GAP * (down - 1)) / down;
  const top = box.y + (box.h - (h * down + GAP * (down - 1))) / 2;
  const tiles = want.ranges.slice(0, shown).map((range, index): RangeTile => {
    const row = Math.floor(index / across);
    // a short last row sits in the middle
    const inRow = Math.min(across, shown - row * across);
    return {
      range,
      x:
        box.x +
        (box.w - (w * inRow + GAP * (inRow - 1))) / 2 +
        (index % across) * (w + GAP),
      y: top + row * (h + GAP),
      w,
      h,
      compact: h < 300,
    };
  });
  scene.ranges.push(...tiles);
  tiles.forEach((tile, index) => {
    const previous = tiles[index - 1];
    if (previous === undefined) return;
    scene.pills.push(
      previous.y === tile.y
        ? orPill(tile.x - GAP / 2, tile.y + tile.h / 2)
        : orPill(tile.x + tile.w / 2, tile.y - GAP / 2),
    );
  });
  const last = tiles.at(-1);
  if (last !== undefined && k > shown) {
    scene.pills.push({
      text: `+${k - shown}`,
      tone: "plain",
      x: last.x + last.w - 8,
      y: last.y + last.h - 30,
      align: "end",
    });
  }
  if (want.count > 1) {
    scene.pills.push({
      text: `×${want.count}`,
      tone: "mono",
      x: box.x + box.w / 2,
      y: top + h * down + GAP * (down - 1) - 26,
      align: "center",
    });
  }
}

function orPill(x: number, y: number): CardPill {
  return {
    text: "or",
    tone: "plain",
    x,
    y: y - PILL.height / 2,
    align: "center",
  };
}

/**
 * Width of a label: its word in bold, then what it holds and its payment
 * pill, if any, each after a gap.
 */
function labelWidth(label: Omit<CardLabel, "x" | "width">) {
  return (
    bodyWidth(label.word) * LABEL_SIZE +
    (label.qualifier === null
      ? 0
      : LABEL_GAP + bodyWidth(label.qualifier) * LABEL_SIZE) +
    (label.payment === null ? 0 : LABEL_GAP + moneyPillWidth(label.payment))
  );
}

function moneyPillWidth(text: string) {
  return bodyWidth(text) * MONEY_PILL.size + MONEY_PILL.padding * 2;
}

/**
 * Put a payment beside a side's pictures: on its label after what the label
 * names when the label holds both at full size, otherwise on a pill under
 * the pictures, which shrinks the box they get. An option sharing the side
 * with others has no label of its own, so its payment always goes under its
 * pictures, worded `short` when the full phrase is wider than its box.
 */
function placePayment(
  payment: { full: string; short: string },
  label: CardLabel | null,
  box: Box,
  scene: CardScene,
): Box {
  const full = `+ ${payment.full}`;
  if (
    label !== null &&
    labelWidth({ ...label, payment: full }) <= label.width
  ) {
    label.payment = full;
    return box;
  }
  scene.pills.push({
    text: moneyPillWidth(full) <= box.w ? full : `+ ${payment.short}`,
    tone: "money",
    x: box.x + box.w / 2,
    y: box.y + box.h - MONEY_PILL.height,
    align: "center",
  });
  return { ...box, h: box.h - PRICE_ROOM };
}

/**
 * The pictures a want row draws in a fan: its collection, each of an "any
 * of" row's collections, or its first range as a card.
 */
function wantPictures(want: CardWant): CardPicture[] {
  switch (want.kind) {
    case "exact":
      return [{ kind: "objekt", objekt: want.objekt }];
    case "choice":
      return want.objekts.map((objekt) => ({ kind: "objekt", objekt }));
    case "range":
      return want.ranges.slice(0, 1).map((range) => ({ kind: "range", range }));
  }
}

/**
 * Lay one option out in its box: a price alone as its tile, a lone range
 * row as its tiles, anything else as a fan of its pictures, with a payment
 * beside them placed as placePayment() places it.
 */
function placeOption(
  option: CardOption,
  box: Box,
  label: CardLabel | null,
  scene: CardScene,
) {
  const [only] = option.wants;
  if (only === undefined) {
    if (option.price !== null) {
      placeMoney(box, "price", PRICE_TONE, option.price, scene);
    }
    return;
  }
  const area =
    option.price === null
      ? box
      : placePayment(
          {
            full: option.price.beside,
            short: option.price.priced
              ? option.price.amount
              : option.price.beside,
          },
          label,
          box,
          scene,
        );
  if (
    option.wants.length === 1 &&
    only.kind === "range" &&
    area.w >= RANGE_MIN.w
  ) {
    placeRanges(only, area, scene);
    return;
  }

  const fan = placeFan(option.wants.flatMap(wantPictures), area, "get", scene);
  // a lone row of copies of one objekt shows how many under its card
  if (option.wants.length === 1 && only.kind === "exact" && only.count > 1) {
    scene.pills.push({
      text: `×${only.count}`,
      tone: "mono",
      ...fan.under,
      align: "center",
    });
    return;
  }
  // an "any of" row counts its collections, any other row its objekts
  const pictures = option.wants.reduce(
    (sum, want) =>
      sum + (want.kind === "choice" ? want.objekts.length : want.count),
    0,
  );
  if (pictures > fan.shown) {
    scene.pills.push({
      text: `+${pictures - fan.shown}`,
      tone: "plain",
      ...fan.more,
      align: "end",
    });
  }
}

/**
 * A box for each of one to three options, side by side with "or" pills
 * between them.
 */
function optionBoxes(count: number, box: Box, scene: CardScene): Box[] {
  const gap = count === 3 ? THREE_GAP : GAP;
  const w = (box.w - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, index) => {
    const x = box.x + index * (w + gap);
    if (index > 0) scene.pills.push(orPill(x - gap / 2, box.y + box.h / 2));
    return { x, y: box.y, w, h: box.h };
  });
}

/**
 * Where everything over the card's two halves sits: each side's label, the
 * offered objekts' fan with their serial or count, or a buy listing's tile,
 * and each option of what the listing asks for. `anyOneOf` is the site's
 * "any one of".
 */
export function cardScene(card: ListingCard, anyOneOf: string): CardScene {
  const offeringLabel: CardLabel = {
    word: "offering",
    qualifier: offeringQualifier(card.offering),
    payment: null,
    x: 48,
    width: 528,
  };
  const askingLabel: CardLabel = {
    word: "asking",
    qualifier: askingQualifier(card.options, anyOneOf),
    payment: null,
    x: 652,
    width: 500,
  };
  const scene: CardScene = {
    labels: [offeringLabel, askingLabel],
    fans: [],
    money: [],
    ranges: [],
    pills: [],
  };

  const { offering } = card;
  if (offering.kind === "buy") {
    placeMoney(OFFERING_BOX, "paying", BUY_TONE, offering.price, scene);
  } else {
    const fan = placeFan(
      offering.objekts.map((objekt) => ({ kind: "objekt", objekt })),
      offering.payment === null
        ? OFFERING_BOX
        : placePayment(
            { full: offering.payment, short: offering.payment },
            offeringLabel,
            OFFERING_BOX,
            scene,
          ),
      "give",
      scene,
    );
    if (offering.count > fan.shown) {
      scene.pills.push({
        text: `+${offering.count - fan.shown}`,
        tone: "plain",
        ...fan.more,
        align: "end",
      });
    } else if (offering.serial !== null && offering.count === 1) {
      scene.pills.push({
        text: formatSerial(offering.serial),
        tone: "mono",
        ...fan.under,
        align: "center",
      });
    }
  }

  const boxes = optionBoxes(card.options.length, ASKING_BOX, scene);
  card.options.forEach((option, index) => {
    const box = boxes[index];
    if (box !== undefined) {
      placeOption(
        option,
        box,
        card.options.length === 1 ? askingLabel : null,
        scene,
      );
    }
  });
  return scene;
}

/**
 * What tints a half: its first picture, blurred, over a gradient of its
 * colour, or a glow of the side's money colour when it has no picture.
 */
export type HalfTint = { image: string | null; ground: string };

const GROUND = "#141519";

/**
 * The colour at `lightness`, keeping its hue and capping its saturation.
 */
function tone(color: string, lightness: number, saturation: number) {
  const [hue, own] = toHsl(color);
  return fromHsl(hue, Math.min(own, saturation), lightness);
}

function colourGround(color: string) {
  return `linear-gradient(180deg, ${tone(color, 0.3, 0.6)} 0%, ${tone(color, 0.17, 0.5)} 55%, ${GROUND} 100%)`;
}

function glow(color: string) {
  return `radial-gradient(circle at 50% 60%, ${withAlpha(color, 0.38)} 0%, ${withAlpha(GROUND, 0)} 70%)`;
}

/**
 * Frame colour for an objekt whose collection the indexer doesn't know.
 */
const UNKNOWN_FRAME = "#888888";

/**
 * Ground for a range without a member's colour.
 */
const RANGE_GROUND = "#7c6fbf";

function pictureTint(picture: CardPicture): HalfTint {
  return picture.kind === "objekt"
    ? {
        image: picture.objekt.image,
        ground: colourGround(picture.objekt.frame ?? UNKNOWN_FRAME),
      }
    : {
        image: picture.range.picture,
        ground: colourGround(picture.range.color ?? RANGE_GROUND),
      };
}

/**
 * Each half's tint: the offered objekts' first, or a buy listing's blue
 * glow; the first option's first picture, or a price's amber glow.
 */
export function halfTints(card: ListingCard): [HalfTint, HalfTint] {
  const offered =
    card.offering.kind === "objekts" ? card.offering.objekts[0] : undefined;
  const [wanted] = (card.options[0]?.wants ?? []).flatMap(wantPictures);
  return [
    offered === undefined
      ? { image: null, ground: glow(BUY_TONE) }
      : pictureTint({ kind: "objekt", objekt: offered }),
    wanted === undefined
      ? { image: null, ground: glow(PRICE_TONE) }
      : pictureTint(wanted),
  ];
}

/**
 * Every image a card draws, so the server downloads only those. `ranges` are the pictures its
 * ranges take, which are member photos and artist logos.
 */
export function cardImages(card: ListingCard, scene: CardScene) {
  return {
    all: [
      ...halfTints(card).map((tint) => tint.image),
      ...scene.fans.map((fan) =>
        fan.picture.kind === "objekt"
          ? fan.picture.objekt.image
          : fan.picture.range.picture,
      ),
      ...scene.ranges.map((tile) => tile.range.picture),
    ],
    ranges: [
      ...scene.fans.flatMap((fan) =>
        fan.picture.kind === "range" ? [fan.picture.range.picture] : [],
      ),
      ...scene.ranges.map((tile) => tile.range.picture),
    ],
  };
}
