import { useMarketBan } from "@/hooks/use-market-ban";
import { useSendOffer } from "@/hooks/use-send-offer";
import { m } from "@/i18n/messages";
import { $sendOffer } from "@/lib/functions/trade-offers";
import { currentAccountQuery } from "@/lib/queries/core";
import { listMatchesQuery } from "@/lib/queries/objekt-queries";
import { offerSerialsQuery } from "@/lib/queries/trades";
import { cn } from "@/lib/utils";
import type { ObjektList } from "@apollo/database/web/types";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { IconHeartBroken, IconRefresh, IconUsers } from "@tabler/icons-react";
import { QueryErrorResetBoundary, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import MarketBanAlert from "../market/market-ban-alert";
import ResponsiveSheet from "../responsive-sheet";
import AccountPicker from "../trade-listings/account-picker";
import { OfferBar } from "../trades/offer-picker";
import { dropToken, offerTones, pickedTokenIds, togglePick } from "../trades/offer-picks";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import ListMatchesContent, { ListMatchesSkeleton, type MatchOffer } from "./list-matches-content";

type Props = {
  list: ObjektList;
};

/**
 * The people whose trade lists pair with this one, each opening to the
 * collections either side would give. Picking cards on both sides builds a
 * direct offer to that person, sent from the bar under them. A viewer with
 * several COSMO accounts picks the one the offer gives from, which starts
 * what they give over. A market ban leaves the matches to browse but stops
 * the offer.
 */
export default function ListMatches({ list }: Props) {
  const { data: account } = useSuspenseQuery(currentAccountQuery);
  const accounts = account?.cosmoAccounts ?? [];
  const marketBan = useMarketBan();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string>();
  // the account the viewer picked while they still link it, else their primary, which leads the list
  const address = accounts.find((link) => link.address === picked)?.address ?? accounts[0]?.address;
  const [offer, setOffer] = useMatchOffer(list.id, address);
  const send = useSendOffer({
    mutationFn: $sendOffer,
    picks: offer,
    sent: m.list_matches_offer_sent,
    counter: false,
    onRefusedToken: (tokenId) =>
      setOffer((prev) => (prev === null ? null : withPartnerAccount(dropToken(prev, tokenId)))),
  });

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <IconUsers />
        {m.list_matches_title()}
      </Button>
      <ResponsiveSheet
        title={m.list_matches_title()}
        aside={
          // the count shares the content's request, and shows once it lands
          <ErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <MatchCount list={list} />
            </Suspense>
          </ErrorBoundary>
        }
        footer={
          offer === null || address === undefined ? undefined : (
            <OfferBar
              eyebrow={
                <ParaglideMessage
                  message={m.list_matches_offer_to}
                  // the partner's account the picks come from, else their primary
                  inputs={{
                    name: offer.account?.username ?? offer.partner.username,
                  }}
                  markup={{
                    // the eyebrow is uppercase, but a username keeps its case
                    user: ({ children }) => <span className="normal-case">{children}</span>,
                  }}
                />
              }
              counts={{
                kind: "copies",
                give: offer.give.size,
                get: offer.get.size,
              }}
              help={m.list_matches_offer_help()}
            >
              <Button
                variant="outline"
                className="max-md:h-11"
                disabled={send.isPending || (offer.give.size === 0 && offer.get.size === 0)}
                onClick={() =>
                  setOffer({
                    partner: offer.partner,
                    account: null,
                    give: new Map(),
                    get: new Map(),
                  })
                }
              >
                {m.list_matches_offer_clear()}
              </Button>
              <Button
                variant="cosmo"
                className="max-md:h-11 max-md:flex-1"
                disabled={
                  marketBan !== null ||
                  offer.give.size === 0 ||
                  offer.get.size === 0 ||
                  send.isPending
                }
                onClick={() =>
                  send.send({
                    address,
                    toUserId: offer.partner.userId,
                    ...pickedTokenIds(offer),
                  })
                }
              >
                {send.isPending && <Spinner />}
                {m.list_matches_offer_send()}
              </Button>
            </OfferBar>
          )
        }
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(next) => {
          if (!next) setOffer(null);
        }}
      >
        {marketBan !== null && (
          <div className="border-b border-border p-4">
            <MarketBanAlert />
          </div>
        )}
        {address !== undefined && (
          <AccountPicker
            accounts={accounts}
            value={address}
            // what's being sent gives from this account
            disabled={send.isPending}
            onChange={setPicked}
            label={m.list_matches_offer_from()}
            className="border-b border-border bg-muted/40 px-4 py-3"
          />
        )}
        <div className="min-h-0 flex-1 overflow-auto px-2 py-3 sm:p-4">
          <QueryErrorResetBoundary>
            {({ reset }) => (
              <ErrorBoundary
                onReset={reset}
                fallbackRender={({ resetErrorBoundary }) => (
                  <div className="flex flex-col items-center gap-2 py-12">
                    <IconHeartBroken className="size-12" />
                    <p className="text-sm">{m.list_matches_error()}</p>
                    <Button variant="outline" onClick={resetErrorBoundary}>
                      <IconRefresh /> {m.common_retry()}
                    </Button>
                  </div>
                )}
              >
                <Suspense fallback={<ListMatchesSkeleton />}>
                  <ListMatchesContent
                    id={list.id}
                    name={list.name}
                    address={address}
                    offer={offer}
                    onExpand={(partner) =>
                      setOffer((prev) =>
                        prev?.partner.userId === partner.userId
                          ? null
                          : {
                              partner,
                              account: null,
                              give: new Map(),
                              get: new Map(),
                            },
                      )
                    }
                    onToggle={(toggle) =>
                      setOffer((prev) => {
                        if (prev === null) return prev;
                        const next = togglePick(prev, toggle.side, toggle.card);
                        return toggle.side === "give"
                          ? next
                          : withPartnerAccount({
                              ...next,
                              account: toggle.account ?? next.account,
                            });
                      })
                    }
                  />
                </Suspense>
              </ErrorBoundary>
            )}
          </QueryErrorResetBoundary>
        </div>
      </ResponsiveSheet>
    </>
  );
}

/**
 * The open partner and the copies picked from them, reset when another
 * opens. Each side's picks belong to the account they were picked from, so
 * they go when it does: the viewer's when they give from another account,
 * and the partner's when a refetch of their copies no longer offers it, as
 * those could neither be taken out nor sent.
 */
function useMatchOffer(listId: string, address: string | undefined) {
  const [offer, setOffer] = useState<MatchOffer | null>(null);
  const [givesFrom, setGivesFrom] = useState(address);
  if (givesFrom !== address) {
    setGivesFrom(address);
    setOffer((prev) => (prev === null ? null : { ...prev, give: new Map() }));
  }

  // the open partner's copies, which their columns suspend on
  const { data: serials } = useQuery({
    ...offerSerialsQuery(listId, offer?.partner.userId ?? "", address ?? ""),
    enabled: offer !== null && address !== undefined,
  });
  const getsFrom = offer?.account?.address;
  if (
    offer !== null &&
    getsFrom !== undefined &&
    serials !== undefined &&
    !serials.get.some((account) => account.address === getsFrom)
  ) {
    setOffer({ ...offer, account: null, get: new Map() });
  }

  return [offer, setOffer] as const;
}

// the partner's account goes with the last copy picked from it
function withPartnerAccount(offer: MatchOffer): MatchOffer {
  return offer.get.size === 0 ? { ...offer, account: null } : offer;
}

function MatchCount({ list }: Props) {
  const { data } = useSuspenseQuery(listMatchesQuery(list.id));
  return (
    <span
      className={cn(
        "truncate text-xs tabular-nums",
        list.type === "have" ? offerTones.give.text : offerTones.get.text,
      )}
    >
      {m.list_matches_count_label({ count: data.partners.length })}
    </span>
  );
}
