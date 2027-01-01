import type { ComposerForm, OfferedRefusals } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import {
  claimerPrice,
  ratioNote,
  ratioSplit,
  ratioWant,
  splitSteps,
} from "@/lib/client/listing-composer";
import type { ComposerDisplay } from "@/lib/client/trade-listings";
import {
  claimerAmounts,
  dirtyOptions,
  formUnitSize,
  type ListingFormValues,
  offersOpen,
} from "@/lib/universal/trade-listing-form";
import { MAX_NOTE_LENGTH } from "@apollo/trades/caps";
import { optionTotals, totalWanted } from "@apollo/trades/composer";
import { closingTrades, paymentTakesOffers, takesWholePool } from "@apollo/trades/listing";
import { useId } from "react";
import { Controller, useWatch } from "react-hook-form";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Textarea } from "../ui/textarea";
import ComposerBuyUnits from "./composer-buy-units";
import ComposerCheckbox from "./composer-checkbox";
import ComposerOffered from "./composer-offered";
import {
  ComposerOfferedPayment,
  ComposerOfferedPaymentButton,
  ComposerPaymentStrip,
} from "./composer-payment";
import PerTradeStepper from "./composer-per-trade";
import ComposerRatio from "./composer-ratio";
import { writeSplit } from "./composer-split";

type FormProps = {
  form: ComposerForm;
};

export function OfferedSection({
  form,
  display,
  offering: { offered, tokenIds, refusals },
  onAdd,
  onChange,
  onAddPayment,
}: FormProps & {
  display: ComposerDisplay;
  offering: OfferedRefusals;
  onAdd: () => void;
  onChange: (offered: ListingFormValues["offered"]) => void;
  onAddPayment: () => void;
}) {
  const [options, offeredPayment] = useWatch({
    control: form.control,
    name: ["options", "offeredPayment"],
  });
  return (
    <ComposerOffered
      action={
        offeredPayment === undefined && (
          <ComposerOfferedPaymentButton
            disabled={claimerAmounts(options).length > 0}
            onAdd={onAddPayment}
          />
        )
      }
      tokenIds={tokenIds}
      tokens={display.tokens}
      refusals={refusals}
      error={form.formState.errors.offered?.message}
      onAdd={onAdd}
      onRemove={(tokenId) => onChange(offered.filter((item) => item.tokenId !== tokenId))}
    />
  );
}

/**
 * The poster's payment, once added: on top of their objekts, or alone,
 * which buys and may take offers, when an empty amount asks for no price.
 */
export function OfferedPayment({
  form,
  currency,
  onAmount,
  onRemove,
}: FormProps & {
  currency: string;
  onAmount: (amount: string) => void;
  onRemove: () => void;
}) {
  const [offeredPayment, maxUnits, mode] = useWatch({
    control: form.control,
    name: ["offeredPayment", "maxUnits", "payment.mode"],
  });

  return (
    offeredPayment !== undefined && (
      <div className="flex flex-col px-4 pb-4">
        <ComposerOfferedPayment
          paying={maxUnits !== undefined}
          currency={currency}
          amount={offeredPayment.amount ?? ""}
          offers={offersOpen(mode)}
          onChange={onAmount}
          onRemove={onRemove}
        />
      </div>
    )
  );
}

/**
 * The listing's payment terms (ComposerPaymentStrip), once either side has a payment. The poster's payment on top of their objekts is a fixed price, so the offers control shows only while the claimer pays or the listing buys (paymentTakesOffers()).
 */
export function PaymentStrip({
  form,
  onOffers,
}: FormProps & { onOffers: (open: boolean) => void }) {
  const [terms, offeredPayment, maxUnits] = useWatch({
    control: form.control,
    name: ["payment", "offeredPayment", "maxUnits"],
  });

  return (
    terms !== undefined && (
      <ComposerPaymentStrip
        currency={terms.currency}
        methods={terms.methods}
        paying={offeredPayment !== undefined}
        offers={
          paymentTakesOffers({ offeredPayment, maxUnits })
            ? {
                open: offersOpen(terms.mode),
                onChange: onOffers,
              }
            : null
        }
        onCurrency={(next) => form.setValue("payment.currency", next, dirtyOptions(form))}
        onMethods={(next) => form.setValue("payment.methods", next, dirtyOptions(form))}
      />
    )
  );
}

/**
 * The ratio, once the want rows ask for something and there are two or more objekts to split it
 * over, or the pool is too small for the ratio or for all the poster needs, so they can change it.
 * A listing with no asking price, or with several options, shows only the poster's side. Unless one
 * trade takes everything, the poster says whether the listing closes once it has everything it asks
 * for, which lets them step the want side too, since the rows then say what they need in all.
 */
export function RatioStrip({ form, currency }: FormProps & { currency: string }) {
  const [offered, unitSize, maxUnits, options, trades] = useWatch({
    control: form.control,
    name: ["offered", "unitSize", "maxUnits", "options", "trades"],
  });
  const terms = { offered: offered.length, unitSize, maxUnits, trades };
  const closing = closingTrades(terms);
  const want = ratioWant(options, currency);
  const asks = totalWanted(options.flat()) > 0;
  const split = ratioSplit(options, closing);
  const note = ratioNote({ offered: offered.length, unitSize, want, options, closing });

  if (
    options.every((wants) => wants.length === 0) ||
    offered.length === 0 ||
    (offered.length === 1 && !note.short)
  ) {
    return null;
  }

  return (
    <ComposerRatio
      unitSize={formUnitSize({ offered, unitSize })}
      bundle={unitSize === undefined}
      offered={offered.length}
      want={want}
      get={
        split === null || !splitSteps(split)
          ? null
          : {
              stepper: <PerTradeStepper form={form} option={0} split={split} size="lg" />,
              price: claimerPrice(split.wants, currency),
            }
      }
      note={note}
      onChange={(next) => {
        form.setValue("unitSize", next, dirtyOptions(form));
        // one trade for everything brings all the poster needs
        if (next === undefined) {
          options.forEach((wants, option) =>
            writeSplit(form, option, {
              wants: optionTotals({ wants, trades: closing?.[option] ?? 1 }),
              trades: 1,
            }),
          );
        }
      }}
    >
      {asks && (closing !== undefined || !takesWholePool(terms)) && (
        <CloseWhenDone form={form} closes={trades !== undefined} several={options.length > 1} />
      )}
    </ComposerRatio>
  );
}

/**
 * Whether a listing with a ratio closes once the poster has everything it asks for, or all of one of
 * `several` options. Unticking it keeps the ratio: the rows go back to saying what each trade asks
 * for, for as long as the pool lasts, and ticking it again starts from needing that much.
 */
function CloseWhenDone({
  form,
  closes,
  several,
}: FormProps & { closes: boolean; several: boolean }) {
  return (
    <ComposerCheckbox
      checked={closes}
      onChange={(checked) =>
        form.setValue(
          "trades",
          checked ? form.getValues("options").map(() => 1) : undefined,
          dirtyOptions(form),
        )
      }
    >
      {several ? m.listing_composer_close_when_option_done() : m.listing_composer_close_when_done()}
    </ComposerCheckbox>
  );
}

/**
 * How many units a buy listing pays for, once the poster's payment stands
 * alone.
 */
export function BuyStrip({ form }: FormProps) {
  const maxUnits = useWatch({ control: form.control, name: "maxUnits" });

  return (
    maxUnits !== undefined && (
      <ComposerBuyUnits
        maxUnits={maxUnits}
        onChange={(next) => form.setValue("maxUnits", next, dirtyOptions(form))}
      />
    )
  );
}

/**
 * The optional note.
 */
export function NoteStrip({ form }: FormProps) {
  const noteId = useId();

  return (
    <div className="border-t border-border bg-muted/40 px-4 py-3">
      <Controller
        control={form.control}
        name="note"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid} className="gap-1">
            <FieldLabel
              htmlFor={noteId}
              className="text-xxs font-medium tracking-widest text-muted-foreground uppercase"
            >
              {m.listing_composer_note()}
            </FieldLabel>
            <Textarea
              id={noteId}
              rows={2}
              dir="auto"
              placeholder={m.listing_composer_note_placeholder()}
              aria-invalid={fieldState.invalid}
              className="min-h-10 resize-none"
              {...field}
              value={field.value ?? ""}
            />
            <div className="flex items-start gap-2">
              {/* the schema's message is English, and length is the only refusal typing reaches */}
              <FieldError className="text-xs">
                {fieldState.invalid
                  ? m.listing_composer_reason_note({ max: MAX_NOTE_LENGTH })
                  : null}
              </FieldError>
              <span
                className={
                  (field.value?.length ?? 0) > MAX_NOTE_LENGTH
                    ? "ml-auto font-mono text-xs text-destructive tabular-nums"
                    : "ml-auto font-mono text-xs text-muted-foreground tabular-nums"
                }
              >
                {field.value?.length ?? 0} / {MAX_NOTE_LENGTH}
              </span>
            </div>
          </Field>
        )}
      />
    </div>
  );
}
