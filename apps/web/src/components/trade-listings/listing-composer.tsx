import { useArtists } from "@/hooks/use-artists";
import { useDismissNotice } from "@/hooks/use-dismiss-notice";
import { useDisplayCurrency } from "@/hooks/use-display-currency";
import { useInvalidateListing } from "@/hooks/use-invalidate-listing";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useOfferedRefusals } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { formatTokenRefusal } from "@/lib/client/errors/trades";
import {
  collectionShown,
  type ComposerDisplay,
  draftComposerDisplay,
  emptyComposerDisplay,
  listingComposerDisplay,
} from "@/lib/client/trade-listings";
import { $editListing, $postListing } from "@/lib/functions/trade-listings";
import { dismissedNoticesQuery } from "@/lib/queries/market";
import { tradeListingDetailKey, tradeListingKey } from "@/lib/queries/trade-listings";
import type { LinkedCosmo } from "@/lib/universal/cosmo-accounts";
import { isRateLimitErrorCode } from "@/lib/universal/errors/rate-limit";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import {
  type ComposerMode,
  dirtyOptions,
  emptyListingForm,
  followUnits,
  followUnitSize,
  formValuesToInput,
  hasFormPayment,
  type ListingFormValues,
  type ListingSubmission,
  listingToFormValues,
  offersOpen,
  paymentPricing,
} from "@/lib/universal/trade-listing-form";
import { acceptanceOf } from "@/lib/universal/trade-listings";
import { track } from "@/lib/utils";
import { MAX_POOL } from "@apollo/trades/caps";
import { type ListingInput, listingInputSchema, paymentTakesOffers } from "@apollo/trades/listing";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import ResponsiveSheet from "../responsive-sheet";
import { Button } from "../ui/button";
import AccountPicker from "./account-picker";
import ComposerDiscardDialog from "./composer-discard-dialog";
import ComposerFooter from "./composer-footer";
import ComposerLiveTrades from "./composer-live-trades";
import ComposerPicker from "./composer-picker";
import ComposerRangeConfirm from "./composer-range-confirm";
import {
  BuyStrip,
  NoteStrip,
  OfferedPayment,
  OfferedSection,
  PaymentStrip,
  RatioStrip,
} from "./composer-sections";
import ComposerOptions from "./composer-want-rows";

type Props = {
  mode: ComposerMode;
  /** the poster's linked COSMO accounts, primary first */
  accounts: readonly LinkedCosmo[];
  /**
   * The account each opening posts from, whose collection the picker lists:
   * the primary to start a new one, the listing's own in an edit, which
   * can't change it.
   */
  address: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Posts a trade listing, or replaces the terms of the poster's open one: the
 * objekts it offers, the rows it asks for, the ratio between them and a
 * note. A new listing starts empty, or from the draft its mode carries. A
 * centred dialog on desktop and a tall bottom drawer on phones; the form
 * lives above that switch, so crossing the breakpoint keeps everything
 * entered.
 */
export default function ListingComposer({
  mode,
  accounts,
  address: initialAddress,
  open,
  onOpenChange,
}: Props) {
  const isDesktop = useMediaQuery();
  const queryClient = useQueryClient();
  const editedListing = mode.kind === "edit" ? mode.listing.id : undefined;
  const invalidateListings = useInvalidateListing();
  const navigate = useNavigate();
  const initialValues = () =>
    mode.kind === "edit"
      ? listingToFormValues(mode.listing)
      : (mode.draft?.values ?? emptyListingForm);
  const initialDisplay = () =>
    mode.kind === "edit"
      ? listingComposerDisplay(mode.listing)
      : mode.draft === undefined
        ? emptyComposerDisplay
        : draftComposerDisplay(mode.draft);

  const form = useForm<ListingFormValues, unknown, ListingInput>({
    resolver: standardSchemaResolver(listingInputSchema),
    defaultValues: initialValues(),
    mode: "onTouched",
  });
  const [view, setView] = useState<"form" | "picker">("form");
  const [address, setAddress] = useState(initialAddress);
  /**
   * An account unlinked in another tab leaves the accounts, and a new
   * listing moves to the primary, which stays the choice if the gone one
   * returns. The objekts picked from the gone account stay in the draft,
   * where the offered check marks each as one the primary can't offer.
   */
  const [primary] = accounts;
  if (
    open &&
    mode.kind === "create" &&
    primary !== undefined &&
    !accounts.some((account) => account.address === address)
  ) {
    setAddress(primary.address);
  }
  // each opening starts from the account the parent names now, as the primary may have changed while it was closed
  const [opened, setOpened] = useState(open);
  if (open !== opened) {
    setOpened(open);
    if (open) setAddress(initialAddress);
  }
  const offering = useOfferedRefusals(form, address, editedListing, view === "form");
  const [display, setDisplay] = useState<ComposerDisplay>(initialDisplay);
  const [discarding, setDiscarding] = useState(false);
  // a submission waiting for the poster to confirm the listing takes offers
  const [held, setHeld] = useState<{
    submission: ListingSubmission;
    // some option claims at once, so not the whole listing waits for offers
    mixed: boolean;
  } | null>(null);
  // read during render so the form keeps it current for requestClose
  const { isDirty } = form.formState;
  // a double click posts once, even before the pending state renders
  const submitting = useRef(false);
  const { data: rangeNoticeDismissed } = useSuspenseQuery({
    ...dismissedNoticesQuery,
    select: (dismissed) => dismissed["range-offers-notice"],
  });
  const { artistList } = useArtists();
  const { currency: displayCurrency } = useDisplayCurrency();
  const currency = useWatch({ control: form.control, name: "payment.currency" }) ?? displayCurrency;
  // each artist's members, keyed as ranges store artists
  const rosters = new Map(
    artistList.map((artist) => [
      artist.id.toLowerCase(),
      artist.artistMembers.map((member) => member.name),
    ]),
  );

  const mutation = useMutation({
    mutationFn: (submission: ListingSubmission) =>
      submission.kind === "create"
        ? $postListing({ data: { address, listing: submission.data } })
        : $editListing({ data: submission.data }),
    onSuccess: (result) => {
      if (result.kind === "token_unavailable") {
        const shown = display.tokens.get(result.tokenId);
        const message = formatTokenRefusal(result.reason, {
          objekt: shown?.name ?? "",
          serial: shown?.serial ?? 0,
        });
        form.setError("offered", { message });
        toast.error(message);
        void queryClient.invalidateQueries({ queryKey: tradeListingKey });
        return;
      }

      if (mode.kind === "create") {
        track("post-listing");
        toast.success(m.listing_composer_posted(), {
          action: {
            label: m.listing_composer_view(),
            onClick: () =>
              void navigate({
                to: "/market/listing/$id",
                params: { id: result.listingId },
              }),
          },
        });
      } else {
        toast.success(m.listing_composer_saved());
      }
      onOpenChange(false);
      void invalidateListings();
    },
    onError: (error) => {
      if (isRateLimitErrorCode(error.message)) {
        toast.error(m.listing_composer_rate_limited_title(), {
          description: m.listing_composer_rate_limited_description(),
        });
        return;
      }

      // the listing's trades or offers moved while the poster was editing, not its terms
      toast.error(
        error.message === "listing_updated" ? m.listing_composer_changed() : formatError(error),
      );
      // the listing moved on while the dialog was open: its terms are gone, or the form may start over
      const gone = error.message === "listing_closed" || error.message === "listing_not_found";
      if (mode.kind === "edit" && (gone || error.message === "listing_updated")) {
        if (gone) onOpenChange(false);
        void invalidateListings();
      }
    },
    onSettled: () => {
      submitting.current = false;
    },
  });
  const dismissRangeNotice = useDismissNotice("range-offers-notice");

  /**
   * Escape, a click outside, a swipe, Close and Cancel all land here: a
   * form with anything entered asks before throwing it away, and nothing
   * closes while a post or save is in flight.
   */
  function requestClose(next: boolean) {
    if (!next && mutation.isPending) return;
    if (!next && isDirty) setDiscarding(true);
    else onOpenChange(next);
  }

  // clearing once the close animation ends keeps the closing form intact
  function handleOpenChangeComplete(next: boolean) {
    if (next) return;
    // the offered check may have found an objekt the page still shows as fine
    if (mode.kind === "edit") {
      void queryClient.invalidateQueries({
        queryKey: tradeListingDetailKey(mode.listing.id),
      });
    }
    form.reset(initialValues());
    mutation.reset();
    setView("form");
    setDisplay(initialDisplay());
  }

  /**
   * A bundle keeps taking the whole pool, and a ratio is held to a smaller
   * one; with no objekts left, the poster's payment buys.
   */
  function setOffered(offered: ListingFormValues["offered"]) {
    form.setValue(
      "unitSize",
      followUnitSize(form.getValues("unitSize"), offered.length),
      dirtyOptions(form),
    );
    form.setValue("offered", offered, dirtyOptions(form));
    syncUnits();
  }

  // a payment with no objekts buys, and anything else buys nothing, so the poster's payment on top goes back to a fixed price
  function syncUnits() {
    const { unitSize, maxUnits } = followUnits(form.getValues());
    form.setValue("unitSize", unitSize, dirtyOptions(form));
    form.setValue("maxUnits", maxUnits, dirtyOptions(form));
    if (!paymentTakesOffers(form.getValues()) && openToOffers()) {
      setPaymentPricing(false);
    }
  }

  // the objekts picked belong to the account they were picked from
  function pickAccount(next: string) {
    setAddress(next);
    setOffered([]);
  }

  function toggleOffered({ collection, objekt: token }: Objekt.Objekt) {
    const { tokenId } = token;
    const offered = form.getValues("offered");

    if (offered.some((item) => item.tokenId === tokenId)) {
      setOffered(offered.filter((item) => item.tokenId !== tokenId));
      return;
    }
    if (offered.length >= MAX_POOL) return;

    setDisplay((current) => ({
      ...current,
      tokens: new Map(current.tokens).set(tokenId, {
        ...collectionShown(collection),
        serial: token.serial,
      }),
    }));
    setOffered([...offered, { tokenId }]);
  }

  // whether the payment takes offers, read as a handler runs so typing an amount doesn't re-render the form
  function openToOffers() {
    return offersOpen(form.getValues("payment")?.mode);
  }

  // a payment on either side needs the listing's currency and methods
  function addPaymentTerms() {
    if (form.getValues("payment") === undefined) {
      form.setValue("payment", { currency: displayCurrency, methods: [] }, dirtyOptions(form));
    }
  }

  /**
   * The payment's amounts and the listing's offer mode change together:
   * `typed` is the amount just typed in the poster's payment or an
   * option's payment row, if any, and every amount and the mode follow
   * from all of them.
   */
  function setPaymentPricing(
    open: boolean,
    typed?: { side: "from"; amount: string } | { side: "to"; option: number; amount: string },
  ) {
    const offered = form.getValues("offeredPayment");
    const rows =
      offered !== undefined
        ? [
            {
              amount: typed?.side === "from" ? typed.amount : (offered.amount ?? ""),
              write: (amount: string | undefined) =>
                form.setValue(
                  "offeredPayment",
                  amount === undefined ? {} : { amount },
                  dirtyOptions(form),
                ),
            },
          ]
        : form.getValues("options").flatMap((wants, option) => {
            const index = wants.findIndex((want) => want.kind === "payment");
            const row = wants[index];
            return row?.kind === "payment"
              ? [
                  {
                    amount:
                      typed?.side === "to" && typed.option === option
                        ? typed.amount
                        : (row.amount ?? ""),
                    write: (amount: string | undefined) =>
                      form.setValue(
                        `options.${option}.${index}`,
                        { kind: "payment", amount },
                        dirtyOptions(form),
                      ),
                  },
                ]
              : [];
          });
    const terms = paymentPricing(
      rows.map((row) => row.amount),
      open,
    );
    rows.forEach((row, position) => row.write(terms.amounts[position]));
    form.setValue("payment.mode", terms.mode, dirtyOptions(form));
  }

  // with no payment left on either side, the terms go too
  function dropUnusedPaymentTerms() {
    if (!hasFormPayment(form.getValues())) {
      form.setValue("payment", undefined, dirtyOptions(form));
    }
  }

  function post(submission: ListingSubmission) {
    if (submitting.current) return;
    submitting.current = true;
    mutation.mutate(submission);
  }

  function submit(values: ListingInput) {
    const submission = formValuesToInput(values, mode, rosters);
    // confirm first when this post adds the listing's first range row, which makes it take offers
    if (
      !rangeNoticeDismissed &&
      hasRangeRow(submission.data.options.flat()) &&
      (mode.kind === "create" ||
        !hasRangeRow(mode.listing.options.flatMap((option) => option.wants)))
    ) {
      setHeld({
        submission,
        mixed: values.options.some((option) => acceptanceOf(option) !== "offer"),
      });
    } else {
      post(submission);
    }
  }

  function confirmRange(dismiss: boolean) {
    if (held === null) return;
    setHeld(null);
    if (dismiss) dismissRangeNotice.mutate();
    post(held.submission);
  }

  const title =
    mode.kind === "create" ? m.listing_composer_title_create() : m.listing_composer_title_edit();

  const shell = (
    <form
      noValidate
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
      className="flex min-h-0 flex-1 flex-col"
    >
      {view === "picker" ? (
        <ComposerPicker
          form={form}
          address={address}
          editedListing={editedListing}
          onToggle={toggleOffered}
          onBack={() => setView("form")}
        />
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <AccountPicker
              accounts={accounts}
              value={address}
              onChange={pickAccount}
              label={m.listing_account_post_from()}
              // what's being posted posts from this account
              disabled={mutation.isPending}
              fixed={mode.kind === "edit" ? m.listing_account_fixed() : undefined}
              className="border-b border-border bg-muted/40 px-4 py-3"
            />
            <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="border-b border-border lg:border-r lg:border-b-0">
                <OfferedSection
                  form={form}
                  display={display}
                  offering={offering}
                  onAdd={() => setView("picker")}
                  onChange={setOffered}
                  onAddPayment={() => {
                    form.setValue("offeredPayment", { amount: "" }, dirtyOptions(form));
                    addPaymentTerms();
                    syncUnits();
                  }}
                />
                <OfferedPayment
                  form={form}
                  currency={currency}
                  onAmount={(amount) => setPaymentPricing(openToOffers(), { side: "from", amount })}
                  onRemove={() => {
                    form.setValue("offeredPayment", undefined, dirtyOptions(form));
                    dropUnusedPaymentTerms();
                    syncUnits();
                  }}
                />
              </div>
              <ComposerOptions
                form={form}
                display={display}
                currency={currency}
                onPaymentAdded={() => {
                  // a new row joins the listing's offer mode, as its others hold it
                  if (form.getValues("payment") === undefined) {
                    addPaymentTerms();
                  } else {
                    setPaymentPricing(openToOffers());
                  }
                }}
                onPaymentRemoved={() => {
                  dropUnusedPaymentTerms();
                  if (form.getValues("payment") !== undefined) {
                    setPaymentPricing(openToOffers());
                  }
                }}
                onPaymentAmount={(option, amount) =>
                  setPaymentPricing(openToOffers(), {
                    side: "to",
                    option,
                    amount,
                  })
                }
                onCollection={(collection) =>
                  setDisplay((current) => ({
                    ...current,
                    collections: new Map(current.collections).set(
                      collection.slug,
                      collectionShown(collection),
                    ),
                  }))
                }
              />
            </div>
            <PaymentStrip form={form} onOffers={(open) => setPaymentPricing(open)} />
            <RatioStrip form={form} currency={currency} />
            {mode.kind === "edit" && <ComposerLiveTrades form={form} mode={mode} />}
            <BuyStrip form={form} />
            <NoteStrip form={form} />
          </div>
          <ComposerFooter
            form={form}
            mode={mode}
            currency={currency}
            rosters={rosters}
            offering={offering}
            pending={mutation.isPending}
            cancel={
              isDesktop ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={mutation.isPending}
                  onClick={() => requestClose(false)}
                >
                  {m.common_cancel()}
                </Button>
              ) : null
            }
          />
        </>
      )}
      <ComposerDiscardDialog
        mode={mode}
        open={discarding}
        pending={mutation.isPending}
        onOpenChange={setDiscarding}
        onDiscard={() => onOpenChange(false)}
      />
      <ComposerRangeConfirm
        mode={mode}
        open={held !== null}
        mixed={held?.mixed ?? false}
        onOpenChange={() => setHeld(null)}
        onContinue={confirmRange}
      />
    </form>
  );

  return (
    <ResponsiveSheet
      title={title}
      closeDisabled={mutation.isPending}
      open={open}
      onOpenChange={requestClose}
      onOpenChangeComplete={handleOpenChangeComplete}
    >
      {shell}
    </ResponsiveSheet>
  );
}

// a range row makes a listing take offers, which the range notice explains
function hasRangeRow(wants: readonly { kind: string }[]) {
  return wants.some((want) => want.kind === "range");
}
