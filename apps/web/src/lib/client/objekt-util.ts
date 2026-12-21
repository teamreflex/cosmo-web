import { m } from "@/i18n/messages";
import { env } from "@/lib/env/client";
import type {
  NonTransferableReason,
  Objekt,
} from "@/lib/universal/objekt-conversion";
import { baseUrl } from "@/lib/utils";
import type { ValidSort } from "@apollo/cosmo/types/common";
import {
  objektBackImageUrl,
  objektFrontImageUrl,
  type ObjektImageName,
} from "@apollo/image";

type BackImageSource = Pick<
  Objekt.Collection,
  "slug" | "backImage" | "backImageVersion"
>;

/**
 * Front image URL at the given size, from our CDN once mirrored and from COSMO
 * until then.
 */
export function getObjektFrontImageUrl(
  collection: Pick<
    Objekt.Collection,
    "slug" | "frontImage" | "frontImageVersion"
  >,
  name: ObjektImageName,
) {
  return objektFrontImageUrl(env.VITE_CDN_URL, collection, name);
}

/**
 * Full-size back image URL, from our CDN once mirrored and from COSMO until
 * then. Back images are only mirrored at full size.
 */
export function getObjektBackImageUrl(collection: BackImageSource) {
  return objektBackImageUrl(env.VITE_CDN_URL, collection);
}

/**
 * The edition of a First or Motion collection, from its collection number.
 * Null for other classes and for numbers outside an edition.
 */
export function collectionEdition(
  collection: Pick<Objekt.Collection, "class" | "collectionNo">,
): string | null {
  if (!["First", "Motion"].includes(collection.class)) return null;
  const number = parseInt(collection.collectionNo);

  if ((number >= 101 && number <= 108) || number === 501) {
    return m.objekt_edition_1st();
  }
  if ((number >= 109 && number <= 116) || number === 502) {
    return m.objekt_edition_2nd();
  }
  if ((number >= 117 && number <= 120) || number === 503) {
    return m.objekt_edition_3rd();
  }
  return null;
}

export class ObjektNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ObjektNotFoundError";
  }
}

/**
 * Why a token can't be sent. A welcome objekt that can be sent carries its reason but isn't
 * held back by it, so it has none here.
 */
export function unsendableReason(
  token: Pick<Objekt.Token, "transferable" | "nonTransferableReason">,
) {
  return token.transferable ? undefined : token.nonTransferableReason;
}

/**
 * The link that opens a collection's detail view on the index.
 */
export function objektUrl(slug: string) {
  return `${baseUrl()}?id=${slug}`;
}

/**
 * Maps a NonTransferableReason to a localized, user-facing label.
 */
export function reasonLabel(reason: NonTransferableReason): string {
  switch (reason) {
    case "welcome-objekt":
      return m.objekt_overlay_welcome_reward();
    case "not-transferable":
      return m.objekt_overlay_not_transferable();
  }
}

const sortLabels = {
  newest: m.filter_sort_newest,
  oldest: m.filter_sort_oldest,
  noAscending: m.filter_sort_no_ascending,
  noDescending: m.filter_sort_no_descending,
  serialAsc: m.filter_sort_serial_asc,
  serialDesc: m.filter_sort_serial_desc,
  memberAsc: m.filter_sort_member_asc,
  memberDesc: m.filter_sort_member_desc,
  duplicatesDesc: m.filter_sort_duplicates_desc,
  mintsAsc: m.filter_sort_mints_asc,
  mintsDesc: m.filter_sort_mints_desc,
} satisfies Record<ValidSort, () => string>;

/**
 * Maps a collection sort to its localized, user-facing label.
 */
export function sortLabel(sort: ValidSort): string {
  return sortLabels[sort]();
}
