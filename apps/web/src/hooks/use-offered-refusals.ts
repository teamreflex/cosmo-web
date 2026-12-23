import { offeredTokenRefusalsQuery } from "@/lib/queries/trade-listings";
import type { ListingFormValues } from "@/lib/universal/trade-listing-form";
import type { TokenRefusalReason } from "@/lib/universal/trade-listings";
import type { ListingInput } from "@apollo/trades/listing";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type UseFormReturn, useWatch } from "react-hook-form";

// the composer's form, as its parts watch it
export type ComposerForm = UseFormReturn<ListingFormValues, unknown, ListingInput>;

export type OfferedRefusals = ReturnType<typeof useOfferedRefusals>;

const noRefusals: ReadonlyMap<number, TokenRefusalReason> = new Map();

/**
 * The offered objekts and why the server refuses any of them, for the offered
 * section and the footer. Adding or removing an objekt asks again, and the
 * last answer stands until the new one arrives, so a refused objekt stays
 * marked and the footer stays blocked. The composer calls it once and keeps
 * it through a trip to the picker, which asks nothing until the form is back.
 */
export function useOfferedRefusals(
  form: ComposerForm,
  address: string,
  editedListing: string | undefined,
  active: boolean,
) {
  const offered = useWatch({ control: form.control, name: "offered" });
  const tokenIds = offered.map((item) => item.tokenId);
  const { data: refusals = noRefusals } = useQuery({
    ...offeredTokenRefusalsQuery(address, tokenIds, editedListing),
    enabled: active && tokenIds.length > 0,
    placeholderData: keepPreviousData,
  });
  return { offered, tokenIds, refusals };
}
