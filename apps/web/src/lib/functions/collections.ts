import { $fetchFilterData } from "@/lib/functions/core";
import { indexer } from "@/lib/server/db/indexer";
import { staffMiddleware } from "@/lib/server/middlewares";
import { generateCollectionMediaKey, getPresignedUploadUrl, r2 } from "@/lib/server/r2.server";
import { getRequestSignal } from "@/lib/server/request.server";
import { ExpectedError } from "@/lib/universal/errors/expected";
import {
  updateCollectionColorsSchema,
  updateCollectionSchema,
} from "@/lib/universal/schema/collections";
import { CosmoDecodeError } from "@apollo/cosmo/errors";
import { runCosmo } from "@apollo/cosmo/runtime";
import { fetchMetadataV3 } from "@apollo/cosmo/server/metadata";
import { normalizeV3 } from "@apollo/cosmo/types/metadata";
import { collections } from "@apollo/database/indexer/schema";
import { isSourceFailure } from "@apollo/image/errors";
import { runImage } from "@apollo/image/runtime";
import { mirrorObjektImage } from "@apollo/image/server";
import { createServerFn } from "@tanstack/react-start";
import { eq, inArray } from "drizzle-orm";
import * as z from "zod";

const MAX_MEDIA_SIZE = 50 * 1024 * 1024; // 50MB
const LATEST_PER_PAGE = 24;

/**
 * Fetch a collection's current metadata from COSMO, which only serves it per objekt.
 */
async function fetchCollectionMetadata(collectionId: string) {
  const objekt = await indexer.query.objekts.findFirst({
    where: { collectionId },
    columns: { id: true },
  });

  if (!objekt) {
    throw new ExpectedError("collection_no_objekt");
  }

  try {
    const v3 = await runCosmo(fetchMetadataV3(objekt.id), getRequestSignal());
    return normalizeV3(v3, objekt.id).objekt;
  } catch (e) {
    // a decode failure means COSMO changed their response shape; let it reach Sentry
    if (e instanceof CosmoDecodeError) throw e;
    console.error("Failed to fetch metadata:", e);
    throw new ExpectedError("metadata_fetch_failed");
  }
}

/**
 * Fetch the most recently minted collections for the admin editor. Page-based
 * rather than cursored since admins flip back and forth between pages.
 */
export const $fetchLatestCollections = createServerFn({ method: "GET" })
  .middleware([staffMiddleware({ site: ["manage"] })])
  .validator(z.object({ page: z.number().int().min(0) }))
  .handler(async ({ data }) => {
    const rows = await indexer.query.collections.findMany({
      // a group is minted at the same instant, so the slug keeps its order and the pages stable
      orderBy: { createdAt: "desc", slug: "asc" },
      limit: LATEST_PER_PAGE,
      offset: data.page * LATEST_PER_PAGE,
    });

    return {
      collections: rows,
      hasNext: rows.length === LATEST_PER_PAGE,
      perPage: LATEST_PER_PAGE,
    };
  });

/**
 * Fetch a single collection by its slug for the admin editor.
 */
export const $fetchCollectionBySlug = createServerFn({ method: "GET" })
  .middleware([staffMiddleware({ site: ["manage"] })])
  .validator(z.object({ slug: z.string().min(1) }))
  .handler(async ({ data }) => {
    const collection = await indexer.query.collections.findFirst({
      where: { slug: data.slug },
    });

    return collection ?? null;
  });

/**
 * Refetch a collection's metadata from COSMO via one of its objekts, returning
 * only the fields the v3 endpoint reliably provides for the editor to apply.
 */
export const $refetchCollectionFromCosmo = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ site: ["manage"] })])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const metadata = await fetchCollectionMetadata(data.id);

    return {
      artist: metadata.artists[0] ?? "",
      member: metadata.member,
      members: metadata.members,
      season: metadata.season,
      collectionNo: metadata.collectionNo,
      class: metadata.class,
      backgroundColor: metadata.backgroundColor,
    };
  });

/**
 * Update an existing collection. Slug and collectionId are immutable and left
 * untouched; season/class are validated against the chosen artist.
 */
export const $updateCollection = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ site: ["manage"] })])
  .validator(updateCollectionSchema)
  .handler(async ({ data }) => {
    const artist = data.artist.toLowerCase();
    const collectionNo = data.collectionNo.toUpperCase();

    const { seasons, classes } = await $fetchFilterData();

    const artistSeasons = seasons.find((s) => s.artistId === artist)?.seasons ?? [];
    if (!artistSeasons.includes(data.season)) {
      throw new ExpectedError("invalid_season_for_artist");
    }

    const artistClasses = classes.find((c) => c.artistId === artist)?.classes ?? [];
    if (!artistClasses.includes(data.class)) {
      throw new ExpectedError("invalid_class_for_artist");
    }

    const [updated] = await indexer
      .update(collections)
      .set({
        artist,
        member: data.member,
        // collection_members_valid() refuses repeats; sorted as the processor writes them
        members: [...new Set(data.members)].toSorted(),
        season: data.season,
        class: data.class,
        collectionNo,
        textColor: data.textColor,
        backgroundColor: data.backgroundColor,
        accentColor: data.accentColor,
        onOffline: data.onOffline,
        hasAudio: data.hasAudio,
        unobtainable: data.unobtainable,
        frontMedia: data.frontMedia,
      })
      .where(eq(collections.id, data.id))
      .returning();

    if (!updated) {
      throw new Error("Failed to update collection");
    }

    return updated;
  });

/**
 * Set one color on many collections, in a single statement so either all of them change or none do.
 */
export const $updateCollectionColors = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ site: ["manage"] })])
  .validator(updateCollectionColorsSchema)
  .handler(async ({ data }) => {
    return indexer
      .update(collections)
      .set({ [data.field]: data.color })
      .where(inArray(collections.id, data.ids))
      .returning();
  });

/**
 * Mirror a collection's images from COSMO into R2 and store their URLs and versions.
 * A replaced front image has a new URL, so the current one is read from COSMO's metadata.
 * Rewrites every file, so it also repairs a partial mirror.
 */
export const $recacheCollectionImages = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ site: ["manage"] })])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const collection = await indexer.query.collections.findFirst({
      where: { id: data.id },
      columns: { slug: true, backImage: true },
    });

    if (!collection) {
      throw new ExpectedError("collection_not_found");
    }

    const { frontImage, thumbnailImage } = await fetchCollectionMetadata(data.id);

    const signal = getRequestSignal() ?? null;
    try {
      var [frontImageVersion, backImageVersion] = await Promise.all([
        runImage(
          mirrorObjektImage(r2, {
            side: "front",
            slug: collection.slug,
            sourceUrl: frontImage,
            force: true,
          }),
          signal,
        ),
        // v3-era collections have no back image
        collection.backImage === ""
          ? null
          : runImage(
              mirrorObjektImage(r2, {
                side: "back",
                slug: collection.slug,
                sourceUrl: collection.backImage,
                force: true,
              }),
              signal,
            ),
      ]);
    } catch (e) {
      // R2 or network failures are genuine and should reach Sentry
      if (e instanceof Error && isSourceFailure(e)) {
        throw new ExpectedError("image_recache_failed");
      }
      throw e;
    }

    const [updated] = await indexer
      .update(collections)
      .set({ frontImage, thumbnailImage, frontImageVersion, backImageVersion })
      .where(eq(collections.id, data.id))
      .returning();

    if (!updated) {
      throw new Error("Failed to update collection");
    }

    return updated;
  });

/**
 * Get a presigned URL for uploading collection media (mp4) to R2. The key is
 * derived from the slug + artist + class (Motion → mco/, Double → dco/).
 */
export const $getCollectionMediaUploadUrl = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ site: ["manage"] })])
  .validator(
    z.object({
      slug: z.string().min(1),
      artist: z.string().min(1),
      objektClass: z.enum(["Motion", "Double"]),
      contentType: z.literal("video/mp4"),
      contentLength: z.number().min(1).max(MAX_MEDIA_SIZE),
    }),
  )
  .handler(async ({ data }) => {
    const key = generateCollectionMediaKey(data.artist.toLowerCase(), data.slug, data.objektClass);

    return getPresignedUploadUrl({
      key,
      contentType: data.contentType,
      contentLength: data.contentLength,
      maxSize: MAX_MEDIA_SIZE,
    });
  });
