import type { ComposerForm, OfferedRefusals } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import { wantedText } from "@/lib/client/listing-composer";
import type { ComposerDisplay } from "@/lib/client/trade-listings";
import {
  claimerAmounts,
  dirtyOptions,
  formUnitSize,
  type ListingFormValues,
  offersOpen,
  stepUnitSize,
} from "@/lib/universal/trade-listing-form";
import { MAX_NOTE_LENGTH } from "@apollo/trades/caps";
import { paymentTakesOffers } from "@apollo/trades/listing";
import { useId } from "react";
import { Controller, useWatch } from "react-hook-form";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Textarea } from "../ui/textarea";
import ComposerBuyUnits from "./composer-buy-units";
import ComposerOffered from "./composer-offered";
import {
  ComposerOfferedPayment,
  ComposerOfferedPaymentButton,
  ComposerPaymentStrip,
} from "./composer-payment";
import ComposerRatio from "./composer-ratio";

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
      <div className="flex flex-col px-4 pb-4 md:px-5">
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
 * The ratio, once the want rows ask for something and there are two or
 * more objekts to split it over, or an edit's ratio takes more than the
 * pool holds, so the poster can lower it. A listing with no asking price,
 * or with several options, shows only the poster's side.
 */
export function RatioStrip({ form, currency }: FormProps & { currency: string }) {
  const [offered, unitSize, options] = useWatch({
    control: form.control,
    name: ["offered", "unitSize", "options"],
  });
  const over = unitSize !== undefined && unitSize > offered.length;
  const wanted = wantedText(options, currency);

  return options.every((wants) => wants.length === 0) || (offered.length < 2 && !over) ? null : (
    <ComposerRatio
      unitSize={formUnitSize({ offered, unitSize })}
      bundle={unitSize === undefined}
      offered={offered.length}
      want={
        // several options trade at several ratios, so only the poster's side shows
        wanted === null || options.length > 1
          ? { kind: "offers" }
          : {
              kind: options.every((wants) => wants.every((want) => want.kind === "payment"))
                ? "price"
                : "objekts",
              text: wanted,
            }
      }
      onChange={(next) =>
        form.setValue("unitSize", stepUnitSize(next, offered.length), dirtyOptions(form))
      }
    />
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
    <div className="border-t border-border bg-muted/40 px-4 py-3.5 md:px-5">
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
