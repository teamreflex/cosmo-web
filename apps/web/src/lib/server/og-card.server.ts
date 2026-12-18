import { $fetchArtists } from "@/lib/functions/artists";
import {
  OG_CARD_FONTS,
  OG_CARD_HEIGHT,
  OG_CARD_WIDTH,
} from "@/lib/universal/og-card";
import halvar from "@/styles/fonts/HalvarBreit-Bd.woff2?inline";
import helveticaBold from "@/styles/fonts/HelveticaNeue-Bd.woff2?inline";
import helveticaMedium from "@/styles/fonts/HelveticaNeue-Md.woff2?inline";
import helveticaRegular from "@/styles/fonts/HelveticaNeue-Rg.woff2?inline";
import dmSans from "@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2?inline";
import jetbrainsMono from "@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?inline";
import type { ReactNode } from "react";
import { render } from "takumi-js";
import { googleFonts } from "takumi-js/helpers";
import { Renderer } from "takumi-js/node";

let renderer:
  | Promise<{
      instance: Renderer;
      fallbackFonts: Awaited<ReturnType<typeof googleFonts>>;
    }>
  | undefined;

/**
 * One renderer for the process, so fonts are parsed once and decoded images are cached between
 * renders. A failed setup is dropped so the next render retries it.
 * Usernames can be Korean, Japanese or Chinese, and event names carry symbols such as ⟡ and ↀ,
 * which the bundled fonts can't draw. Noto Sans families cover them as a fallback, split by Google
 * Fonts into unicode-range subsets that only download once a card's text needs them.
 */
function getRenderer() {
  renderer ??= (async () => {
    const instance = new Renderer();
    const fonts = [
      { name: OG_CARD_FONTS.display, uri: halvar },
      { name: OG_CARD_FONTS.body, uri: dmSans },
      { name: OG_CARD_FONTS.mono, uri: jetbrainsMono },
      { name: OG_CARD_FONTS.objekt, uri: helveticaRegular },
      { name: OG_CARD_FONTS.objekt, uri: helveticaMedium },
      { name: OG_CARD_FONTS.objekt, uri: helveticaBold },
    ];
    for (const font of fonts) {
      const data = await (await fetch(font.uri)).arrayBuffer();
      await instance.registerFont({ name: font.name, data });
    }
    const fallbackFonts = await googleFonts([
      ...[
        "Noto Sans KR",
        "Noto Sans JP",
        "Noto Sans SC",
        "Noto Sans Symbols",
      ].map((name) => ({ name, weight: [400, 700] })),
      { name: "Noto Sans Math", weight: [400] },
    ]);
    return { instance, fallbackFonts };
  })();

  renderer.catch(() => {
    renderer = undefined;
  });

  return renderer;
}

type CardImage = {
  src: string;
  data: ArrayBuffer;
};

async function download(src: string) {
  const response = await fetch(src, {
    headers: { "User-Agent": "apollo.cafe (internal)" },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`${response.status} ${src}`);
  return await response.arrayBuffer();
}

const KEPT_FOR = 1000 * 60 * 60 * 24;
const keptImages = new Map<
  string,
  { at: number; data: Promise<ArrayBuffer> }
>();

/**
 * An artist's logo, a member's photo or an era's art, held in memory for a day. There are a few
 * dozen of each, they are small and rarely change, and their hosts are far enough away that
 * fetching one takes longer than rendering the card. A failed download is dropped so the next card
 * retries it.
 */
function keptImage(src: string) {
  const held = keptImages.get(src);
  if (held !== undefined && Date.now() - held.at < KEPT_FOR) return held.data;

  const data = download(src);
  keptImages.set(src, { at: Date.now(), data });
  data.catch(() => {
    keptImages.delete(src);
  });
  return data;
}

/**
 * Download each distinct image once, dropping any that fail so one broken image doesn't take the
 * whole card down. The ones named in `kept`, which only ever holds artist logos, member photos and
 * era art, come from memory after their first download.
 * `shown()` returns the src of an image that downloaded, and null for one that didn't.
 */
export async function fetchCardImages(
  sources: Iterable<string | null>,
  kept: Iterable<string | null> = [],
) {
  const keep = new Set(kept);
  const results = await Promise.allSettled(
    [...new Set([...sources, ...keep])]
      .filter((src) => src !== null)
      .map(async (src) => ({
        src,
        data: await (keep.has(src) ? keptImage(src) : download(src)),
      })),
  );
  const images = results.flatMap((result): CardImage[] =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  const loaded = new Set(images.map((image) => image.src));

  return {
    images,
    shown: (src: string | null) =>
      src !== null && loaded.has(src) ? src : null,
  };
}

/**
 * Every artist with their name and logo from the cached artist list, in the order the site lists
 * them (artistsQuery's artistList).
 */
export async function fetchCardArtists() {
  const { artists } = await $fetchArtists();
  return Object.values(artists)
    .toSorted((a, b) => a.comoTokenId - b.comoTokenId)
    .map((artist) => ({
      id: artist.id,
      name: artist.title,
      logo: artist.logoImageUrl,
    }));
}

/**
 * Render a card to JPEG; it has no transparency, and PNG is about 5x the size.
 */
export async function renderOgCard(element: ReactNode, images: CardImage[]) {
  const { instance, fallbackFonts } = await getRenderer();

  return await render(element, {
    renderer: instance,
    fonts: fallbackFonts,
    width: OG_CARD_WIDTH,
    height: OG_CARD_HEIGHT,
    format: "jpeg",
    quality: 85,
    images,
    jsx: { tailwindClassesProperty: "className" },
  });
}
