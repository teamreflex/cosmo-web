import { m } from "@/i18n/messages";
import { getLocale } from "@/i18n/runtime";
import { MAX_PAYMENT_AMOUNT } from "@apollo/trades/payment";
import * as z from "zod";
import { currencySchema } from "./currency";

export const listTypes = ["regular", "have", "want", "sale"] as const;
export type ListType = (typeof listTypes)[number];

export const listNameSchema = z
  .string()
  .trim()
  .min(3, "Name must be at least 3 characters long")
  .max(24, "Name cannot be longer than 24 characters")
  .refine(
    (value) => /^[a-zA-Z0-9 ]+$/.test(value),
    "Name can only use letters, numbers and spaces",
  );

const descriptionSchema = z.string().max(500, "Description cannot be longer than 500 characters");

const baseCreate = z.object({
  name: listNameSchema,
  description: descriptionSchema.nullish(),
});

const createRegularListSchema = baseCreate.extend({
  type: z.literal("regular"),
});

const createHaveListSchema = baseCreate.extend({
  type: z.literal("have"),
  discoverable: z.boolean(),
  pairListId: z.uuid().nullable(),
});

const createWantListSchema = baseCreate.extend({
  type: z.literal("want"),
  discoverable: z.boolean(),
  pairListId: z.uuid().nullable(),
});

const createSaleListSchema = baseCreate.extend({
  type: z.literal("sale"),
  currency: currencySchema,
});

export const createObjektListSchema = z.discriminatedUnion("type", [
  createRegularListSchema,
  createHaveListSchema,
  createWantListSchema,
  createSaleListSchema,
]);

const baseUpdate = z.object({
  id: z.uuid(),
  name: listNameSchema,
  description: descriptionSchema.nullish(),
});

const updateRegularListSchema = baseUpdate.extend({
  type: z.literal("regular"),
});

const updateHaveListSchema = baseUpdate.extend({
  type: z.literal("have"),
  discoverable: z.boolean(),
  pairListId: z.uuid().nullable(),
});

const updateWantListSchema = baseUpdate.extend({
  type: z.literal("want"),
  discoverable: z.boolean(),
  pairListId: z.uuid().nullable(),
});

const updateSaleListSchema = baseUpdate.extend({
  type: z.literal("sale"),
  currency: currencySchema,
});

export const updateObjektListSchema = z.discriminatedUnion("type", [
  updateRegularListSchema,
  updateHaveListSchema,
  updateWantListSchema,
  updateSaleListSchema,
]);

export const deleteObjektListSchema = z.object({
  id: z.uuid(),
});

export const MAX_OBJEKT_SELECTIONS = 500;

export const addObjektsToListSchema = z.object({
  objektListId: z.uuid(),
  slugs: z.array(z.string()).min(1).max(MAX_OBJEKT_SELECTIONS),
});

export const addObjektsToHaveListSchema = z.object({
  objektListId: z.uuid(),
  objekts: z
    .array(
      z.object({
        tokenId: z.string(),
      }),
    )
    .min(1)
    .max(MAX_OBJEKT_SELECTIONS),
});

export const addObjektsToWantListSchema = z.object({
  objektListId: z.uuid(),
  objekts: z
    .array(
      z.object({
        slug: z.string(),
        // want-list entries stack, so one add can represent multiple copies
        quantity: z.number().int().min(1).max(100).default(1),
      }),
    )
    .min(1)
    .max(MAX_OBJEKT_SELECTIONS),
});

/**
 * A sale price keeps to the amounts a trade's payment takes, because the
 * market stats jobs multiply every price by its currency's rate in one query,
 * which fails for all of them when one leaves the range of a `real`.
 */
const MIN_SALE_PRICE = 0.01;
const MAX_SALE_PRICE = MAX_PAYMENT_AMOUNT / 100;
const salePriceError = () =>
  m.list_sale_price_invalid({
    min: MIN_SALE_PRICE.toLocaleString(getLocale()),
    max: MAX_SALE_PRICE.toLocaleString(getLocale()),
  });
export const salePriceSchema = z
  .number()
  .min(MIN_SALE_PRICE, { error: salePriceError })
  .max(MAX_SALE_PRICE, { error: salePriceError })
  .nullable();

export const addObjektsToSaleListSchema = z.object({
  objektListId: z.uuid(),
  entries: z
    .array(
      z.object({
        tokenId: z.string(),
        price: salePriceSchema,
      }),
    )
    .min(1)
    .max(MAX_OBJEKT_SELECTIONS),
});

const updateEntryBase = z.object({
  objektListId: z.uuid(),
  objektListEntryId: z.uuid(),
  price: salePriceSchema,
});

export const updateTokenEntrySchema = updateEntryBase.extend({
  kind: z.literal("token"),
});

export const updateCollectionEntrySchema = updateEntryBase.extend({
  kind: z.literal("collection"),
  quantity: z.number().int().min(1).max(99),
});

export const updateObjektListEntrySchema = z.discriminatedUnion("kind", [
  updateTokenEntrySchema,
  updateCollectionEntrySchema,
]);

export const removeObjektFromListSchema = z.object({
  objektListId: z.uuid(),
  objektListEntryId: z.uuid(),
});

export const saleListFormSchema = z.object({
  rows: z.array(
    z
      .object({
        selected: z.boolean(),
        price: z.number().nullable(),
      })
      .refine((row) => !row.selected || salePriceSchema.safeParse(row.price).success, {
        error: salePriceError,
        path: ["price"],
      }),
  ),
});
export type SaleListFormValues = z.infer<typeof saleListFormSchema>;

export const findTradePartnersSchema = z.object({
  listId: z.uuid(),
});

export const generateDiscordListSchema = z.object({
  haveId: z.uuid(),
  wantId: z.uuid(),
});
