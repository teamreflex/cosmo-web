import ObjektPicker, {
  type CollectionQuery,
} from "@/components/objekt-picker/objekt-picker";
import type { PickerScope } from "@/components/objekt-picker/picker-filters";
import { PickerFallback } from "@/components/objekt-picker/picker-grid";
import { SheetFill } from "@/components/responsive-sheet";
import { m } from "@/i18n/messages";
import { offerBlock } from "@/lib/client/trade-listings";
import { tradeTokenStatesQuery } from "@/lib/queries/trade-listings";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { TokenFlags } from "@apollo/trades/holdings";
import { IconHeartBroken, IconRefresh } from "@tabler/icons-react";
import {
  QueryErrorResetBoundary,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { type ReactNode, Suspense } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { useEventCallback } from "usehooks-ts";
import { Button } from "../ui/button";
import ComposerPickerCard from "./composer-picker-card";

type Props = {
  /** the address whose collection is listed */
  address: string;
  /** what heads the picker beside Done */
  heading: ReactNode;
  /** the want row's values the filters offer, when there is one */
  scope?: PickerScope;
  /** the query listing what the want row takes, when there is one */
  collectionQuery?: CollectionQuery;
  picked: ReadonlySet<number>;
  /** as many objekts are picked as fit, so only removing works */
  full: boolean;
  /** copies picked for a listing's other rows, which this one can't take */
  elsewhere?: ReadonlySet<number>;
  /** the listing being edited, whose own trades don't grey its objekts */
  editedListing?: string;
  /** what a picked card's pill says, when it has one */
  pickedLabel: string | null;
  /**
   * Another party's objekts that can't be traded now, greyed without why, for a collection that
   * isn't the viewer's own: only an address's holder may read its locks and live trades.
   */
  unusable?: ReadonlySet<number>;
  onToggle: (objekt: Objekt.Objekt) => void;
  onDone: () => void;
};

/**
 * Picks objekts to trade from the viewer's collection, or the other party's for a poster's counter.
 * Objekts that can't be traded right now stay in the grid, greyed with why, or only as unavailable
 * in another party's collection.
 * A failed read stays inside the picker, so the form around it keeps what was entered.
 */
export default function TradePicker({
  address,
  heading,
  onDone,
  picked,
  unusable,
  ...props
}: Props) {
  return (
    <SheetFill>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2.5 md:px-5">
        {heading}
        <Button type="button" size="sm" onClick={onDone} className="ml-auto">
          {m.listing_composer_picker_done({ count: picked.size })}
        </Button>
      </div>

      <QueryErrorResetBoundary>
        {({ reset }) => (
          <ErrorBoundary
            onReset={reset}
            // another account reads its own states
            resetKeys={[address]}
            fallbackRender={({ resetErrorBoundary }) => (
              <div className="flex flex-col items-center gap-2 py-12">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <IconHeartBroken className="size-5" />
                  {m.error_loading_objekts()}
                </p>
                <Button variant="outline" onClick={resetErrorBoundary}>
                  <IconRefresh /> {m.common_retry()}
                </Button>
              </div>
            )}
          >
            <Suspense fallback={<PickerFallback />}>
              {unusable === undefined ? (
                <PickerWithStates
                  address={address}
                  picked={picked}
                  {...props}
                />
              ) : (
                <PickerCards
                  address={address}
                  picked={picked}
                  states={noFlags}
                  unusable={unusable}
                  {...props}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        )}
      </QueryErrorResetBoundary>
    </SheetFill>
  );
}

// another party's collection is read without its locks and live trades
const noFlags: TokenFlags = { locked: new Set(), live: new Set() };

type CardsProps = Omit<Props, "heading" | "onDone">;

// the viewer's own collection, greyed with why each objekt can't be traded
function PickerWithStates(props: CardsProps) {
  const { data: states } = useSuspenseQuery(
    tradeTokenStatesQuery(props.address, props.editedListing),
  );
  return <PickerCards {...props} states={states} />;
}

function PickerCards({
  address,
  scope,
  collectionQuery,
  picked,
  full,
  elsewhere,
  pickedLabel,
  unusable,
  onToggle,
  states,
}: CardsProps & { states: TokenFlags }) {
  const toggle = useEventCallback(onToggle);

  return (
    <ObjektPicker
      address={address}
      lockedTokenIds={states.locked}
      scope={scope}
      collectionQuery={collectionQuery}
      className="min-h-0 flex-1"
      renderCard={(objekt, { priority }) => {
        const { tokenId } = objekt.objekt;
        return (
          <ComposerPickerCard
            objekt={objekt}
            picked={picked.has(tokenId)}
            blocked={
              elsewhere?.has(tokenId)
                ? m.listing_detail_card_other_row()
                : unusable?.has(tokenId)
                  ? m.list_matches_card_unavailable()
                  : offerBlock(objekt.objekt, states)
            }
            full={full}
            pickedLabel={pickedLabel}
            priority={priority}
            onToggle={toggle}
          />
        );
      }}
    />
  );
}
