import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { dismissedNoticesQuery } from "@/lib/queries/market";
import { marketPageCardPath } from "@/lib/universal/market-page-card";
import { OG_CARD_SIZE } from "@/lib/universal/og-card";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/market")({
  /**
   * Read once per page load, so SSR renders the market notice open or closed,
   * and the listing composer reads whether to confirm a range without suspending.
   */
  loader: async ({ context }) => {
    await context.queryClient.query({
      ...dismissedNoticesQuery,
      staleTime: "static",
    });
  },
  // every market tab shares the market's card; a page with its own embed, a listing's, replaces it
  head: () =>
    defineHead({
      title: m.market_header(),
      embed: {
        thumbnail: marketPageCardPath(),
        thumbnailDimensions: OG_CARD_SIZE,
      },
    }),
});
