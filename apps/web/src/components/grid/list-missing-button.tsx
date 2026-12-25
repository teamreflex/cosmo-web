import ListingComposer from "@/components/trade-listings/listing-composer";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useMarketBan } from "@/hooks/use-market-ban";
import { useProfileTarget } from "@/hooks/use-profile";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { currentAccountQuery } from "@/lib/queries/core";
import { gridCollectionsQuery } from "@/lib/queries/grid";
import { dismissedNoticesQuery } from "@/lib/queries/market";
import { tradeTokenStatesQuery } from "@/lib/queries/trade-listings";
import type { NumberPool } from "@/lib/universal/grid";
import { gridListingTerms } from "@/lib/universal/grid-listing";
import type { ListingDraft } from "@/lib/universal/trade-listing-form";
import { isEqual } from "@apollo/util";
import { IconArrowsExchange } from "@tabler/icons-react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";

type Props = {
  // the edition's numbers as its row counts them
  numbers: NumberPool[];
  target: number;
};

/**
 * Opens the listing composer on a draft that trades the edition's spare copies for the ones it is
 * missing to reach the target (gridListingTerms()), posting from the profile's account. The viewer
 * reviews and posts it like any new listing. Only the account's owner gets the button, and not while
 * they're banned from the market.
 */
export default function ListMissingButton({ numbers, target }: Props) {
  const queryClient = useQueryClient();
  const address = useProfileTarget((profile) => profile.cosmo.address);
  const { data: accounts } = useSuspenseQuery({
    ...currentAccountQuery,
    select: (account) => account?.cosmoAccounts,
  });
  const marketBan = useMarketBan();
  const linked = accounts?.find((account) => isEqual(account.address, address));
  const [draft, setDraft] = useState<ListingDraft | null>(null);
  const [open, setOpen] = useState(false);

  const prepare = useMutation({
    mutationFn: async (from: string): Promise<ListingDraft> => {
      const [collections, held] = await Promise.all([
        queryClient.query(gridCollectionsQuery(numbers.flatMap((pool) => pool.slugs))),
        queryClient.query(tradeTokenStatesQuery(from)),
        // the composer reads it without suspending, as the market's pages preload it
        queryClient.query(dismissedNoticesQuery),
      ]);
      const { values, spares } = gridListingTerms(
        numbers,
        target,
        new Set([...held.locked, ...held.live]),
      );
      const byNumber = new Map(
        collections.map((collection) => [collection.collectionNo, collection]),
      );
      return {
        values,
        tokens: spares.flatMap((spare) => {
          const collection = byNumber.get(spare.collectionNo);
          return collection === undefined
            ? []
            : [
                {
                  tokenId: Number(spare.tokenId),
                  serial: spare.serial,
                  collection,
                },
              ];
        }),
        collections,
      };
    },
    onSuccess: (prepared) => {
      // the composer mounts closed on the draft, so its enter transition runs
      flushSync(() => setDraft(prepared));
      setOpen(true);
    },
    onError: (error) => toast.error(formatError(error)),
  });

  if (accounts === undefined || linked === undefined || marketBan !== null) return null;

  return (
    <>
      <Button
        variant="default"
        className="max-sm:h-10"
        disabled={prepare.isPending}
        onClick={() => prepare.mutate(linked.address)}
      >
        {prepare.isPending ? <Spinner /> : <IconArrowsExchange />}
        {m.grid_create_listing()}
      </Button>
      {draft !== null && (
        <ListingComposer
          // a draft with other terms starts the form over
          key={JSON.stringify(draft.values)}
          mode={{ kind: "create", draft }}
          accounts={accounts}
          address={linked.address}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}
