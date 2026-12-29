import type { ComposerForm } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import type { ComposerDisplay } from "@/lib/client/trade-listings";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import {
  countsTotals,
  dirtyOptions,
  type ListingFormWant,
  offersOpen,
} from "@/lib/universal/trade-listing-form";
import { MAX_LISTING_OPTIONS } from "@apollo/trades/caps";
import {
  addExactWant,
  canAddWant,
  canStep,
  optionTotals,
  splitTotals,
  stepCount,
  totalWanted,
} from "@apollo/trades/composer";
import { choiceRepeats, closingTrades } from "@apollo/trades/listing";
import { IconPlus } from "@tabler/icons-react";
import { Fragment, type ReactNode, useRef, useState } from "react";
import { useFieldArray, useWatch } from "react-hook-form";
import { Button } from "../ui/button";
import { FieldError } from "../ui/field";
import ComposerChoiceRow from "./composer-choice-row";
import ComposerExactRow from "./composer-exact-row";
import ComposerExactSearch from "./composer-exact-search";
import { ComposerPaymentRow } from "./composer-payment";
import PerTradeStepper from "./composer-per-trade";
import ComposerRangeRow from "./composer-range-row";
import { writeSplit } from "./composer-split";
import ComposerStepper from "./composer-stepper";
import { OrDivider } from "./want-label";

type Props = {
  form: ComposerForm;
  display: ComposerDisplay;
  /** the listing's currency, which the payment rows show */
  currency: string;
  onCollection: (collection: Objekt.Collection) => void;
  /** a payment was added, which needs the listing's payment terms */
  onPaymentAdded: () => void;
  /** a payment was removed, which may leave the terms unused */
  onPaymentRemoved: () => void;
  /** an option's claimer amount was typed, which may change the offer mode */
  onPaymentAmount: (option: number, amount: string) => void;
};

/**
 * What the poster asks for in return: one to MAX_LISTING_OPTIONS options,
 * an "or" between them, of which the claimer gives one. "Add option" sits
 * on the heading's line while there is one, so a one-option listing's form
 * keeps its height, and under the options once there are several. An
 * option is removed with its rows. Each option remounts under a new key
 * when one before it goes, so its rows read their new place in the form.
 */
export default function ComposerOptions(props: Props) {
  const { form } = props;
  const { formState } = form;
  const count = useWatch({
    control: form.control,
    name: "options",
    compute: (options) => options.length,
  });
  const [keys, setKeys] = useState(() => Array.from({ length: count }, (_, index) => index));
  const next = useRef(count);
  const canAdd = count < MAX_LISTING_OPTIONS;
  const several = count > 1;

  function addOption() {
    form.setValue("options", [...form.getValues("options"), []], dirtyOptions(form));
    const trades = form.getValues("trades");
    if (trades !== undefined) {
      form.setValue("trades", [...trades, 1], dirtyOptions(form));
    }
    setKeys((current) => [...current, next.current++]);
  }

  function removeOption(index: number) {
    const removed = form.getValues("options")[index] ?? [];
    form.setValue(
      "options",
      form.getValues("options").filter((_, option) => option !== index),
      dirtyOptions(form),
    );
    form.setValue(
      "trades",
      form.getValues("trades")?.filter((_, option) => option !== index),
      dirtyOptions(form),
    );
    setKeys((current) => [
      ...current.slice(0, index),
      ...current.slice(index + 1).map(() => next.current++),
    ]);
    if (removed.some((want) => want.kind === "payment")) {
      props.onPaymentRemoved();
    }
  }

  return (
    <section className="flex flex-col gap-3 px-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xxs font-medium tracking-widest text-amber-700 uppercase dark:text-amber-500">
          {m.listing_composer_looking_for()}
        </span>
        {!several && (
          <button
            type="button"
            onClick={addOption}
            className="flex items-center gap-1 text-xxs font-medium tracking-widest text-muted-foreground uppercase hover:text-foreground"
          >
            <IconPlus className="size-3" />
            {m.listing_composer_add_option()}
          </button>
        )}
      </div>

      {Array.from({ length: count }, (_, index) => (
        <Fragment key={keys[index] ?? `reset-${index}`}>
          {index > 0 && <OrDivider />}
          <OptionRows
            {...props}
            option={index}
            onRemoveOption={several ? () => removeOption(index) : undefined}
          />
        </Fragment>
      ))}

      {several && canAdd && (
        <Button
          type="button"
          variant="ghost"
          onClick={addOption}
          className="h-11 border border-dashed border-input text-muted-foreground"
        >
          <IconPlus />
          {m.listing_composer_add_option()}
        </Button>
      )}

      <FieldError errors={[formState.errors.options?.root, formState.errors.options]} />
    </section>
  );
}

/**
 * One option's rows: exact rows for copies of one collection, "any of"
 * rows for any mix of a few named collections, range rows for any objekts
 * matching some values, in the order they're added, and a payment row,
 * kept last, while the poster isn't paying on top of their objekts. With
 * several options, its box is headed with its name and what it asks for,
 * and can be removed.
 *
 * The rows show what the poster needs in all (countsTotals()), which the
 * option's trades split evenly, or what each trade asks for on a listing
 * that never closes on its own. With several options, each says its own
 * side of the ratio under its rows, since they trade at different ones.
 */
function OptionRows({
  form,
  display,
  currency,
  onCollection,
  onPaymentAdded,
  onPaymentRemoved,
  onPaymentAmount,
  option,
  onRemoveOption,
}: Props & {
  option: number;
  /** removes the option, offered once there are several */
  onRemoveOption: (() => void) | undefined;
}) {
  const { control, formState } = form;
  const { fields, append, insert, remove } = useFieldArray({
    control,
    name: `options.${option}`,
  });
  const wants = useWatch({ control, name: `options.${option}` });
  const [offered, unitSize, maxUnits, allTrades] = useWatch({
    control,
    name: ["offered", "unitSize", "maxUnits", "trades"],
  });
  const terms = { offered: offered.length, unitSize, maxUnits, trades: allTrades };
  const closing = closingTrades(terms)?.[option];
  const trades = closing ?? 1;
  // the rows at what the poster needs in all, or at what each trade asks for
  const totals = optionTotals({ wants, trades });
  // while the claimer's payment takes offers, an empty amount asks for no price
  const mode = useWatch({ control, name: "payment.mode" });
  // the poster pays on top, so no option can ask for a payment
  const posterPays = useWatch({
    control,
    name: "offeredPayment",
    compute: (offered) => offered !== undefined,
  });
  const [searching, setSearching] = useState(false);
  const roomForRow = canAddWant(totals);
  const paymentRow = wants.findIndex((want) => want.kind === "payment");

  /**
   * What each trade asks for as the poster last chose it (`chosen`): as the form opened, by stepping
   * the ratio or by removing a row. Stepping a row only changes it to `split` while the new totals
   * don't divide by it.
   */
  const perTrade = totalWanted(wants);
  const [held, setHeld] = useState({ chosen: perTrade, split: perTrade });
  if (held.split !== perTrade) setHeld({ chosen: perTrade, split: perTrade });

  /**
   * New totals split into trades of what the poster chose, or as near under it as they divide
   * (splitTotals()). Without a ratio to hold, or a goal to reach, each trade asks for the whole of it.
   */
  function split(next: ListingFormWant[]) {
    if (closing === undefined) return splitTotals(next, Infinity);
    const divided = splitTotals(next, Math.max(held.chosen, 1));
    setHeld({ ...held, split: totalWanted(divided.wants) });
    return divided;
  }

  // objekt rows go above the payment row, which stays last
  function addRow(want: ListingFormWant) {
    const next = split([...totals, want]);
    writeSplit(form, option, { ...next, wants: next.wants.slice(0, -1) });
    const added = next.wants.at(-1) ?? want;
    if (paymentRow === -1) append(added);
    else insert(paymentRow, added);
  }
  const firstRange = wants.findIndex((want) => want.kind === "range");

  function setWant(index: number, want: ListingFormWant) {
    form.setValue(`options.${option}.${index}`, want, dirtyOptions(form));
  }

  function pickCollection(collection: Objekt.Collection) {
    onCollection(collection);
    const added = addExactWant(totals, collection.slug);
    const want = added.index === null ? undefined : added.wants[added.index];
    if (added.index !== null && want !== undefined) {
      if (added.index === totals.length) addRow(want);
      else writeSplit(form, option, split(added.wants));
    }
    setSearching(false);
  }

  const total =
    paymentRow !== -1 && totalWanted(totals) === 0
      ? m.listing_detail_kind_payment()
      : m.listing_composer_trade_total({ count: totalWanted(totals) });
  const paymentDisabled = !roomForRow || paymentRow !== -1 || posterPays;
  function addPayment() {
    append({ kind: "payment", amount: "" });
    onPaymentAdded();
  }

  return (
    <div className="flex flex-col gap-2.5 panel-inset p-3">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-xxs font-medium tracking-widest text-muted-foreground uppercase">
          {onRemoveOption === undefined
            ? total
            : `${m.listing_option_label({ number: option + 1 })} · ${total}`}
        </span>
        {/* phones keep the Payment button on the heading's line, so it adds no row */}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={paymentDisabled}
          onClick={addPayment}
          className="-my-2.5 h-8 border border-dashed border-amber-500/55 md:hidden"
        >
          <IconPlus />
          {m.listing_detail_kind_payment()}
        </Button>
        {onRemoveOption !== undefined && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onRemoveOption}
            className="text-muted-foreground max-md:-my-2.5 max-md:h-8"
          >
            {m.listing_composer_remove_option()}
          </Button>
        )}
      </div>

      {fields.map((field, index) => {
        const want = wants[index];
        if (want === undefined) return null;
        if (want.kind === "payment") {
          return (
            <ComposerPaymentRow
              key={field.id}
              currency={currency}
              amount={want.amount ?? ""}
              offers={offersOpen(mode)}
              onChange={(amount) => onPaymentAmount(option, amount)}
              onRemove={() => {
                remove(index);
                onPaymentRemoved();
              }}
            />
          );
        }
        const count = want.count * trades;
        const countLabel = countsTotals(terms)
          ? m.listing_composer_need()
          : m.listing_composer_per_trade();
        const stepper = (
          <span className="flex items-center gap-2.5">
            <span aria-hidden className="text-xs text-muted-foreground">
              {countLabel}
            </span>
            <ComposerStepper
              value={count}
              canDecrement={canStep(totals, index, -1)}
              canIncrement={
                canStep(totals, index, 1) &&
                // an "any of" row takes one of each while the listing counts what the poster has
                (closing === undefined || !choiceRepeats({ ...want, count: count + 1 }, 1))
              }
              labels={{
                group: countLabel,
                fewer: m.listing_composer_fewer(),
                more: m.listing_composer_more(),
              }}
              onStep={(delta) =>
                writeSplit(
                  form,
                  option,
                  split(
                    totals.with(index, {
                      ...want,
                      count: stepCount(totals, index, delta),
                    }),
                  ),
                )
              }
            />
          </span>
        );

        switch (want.kind) {
          case "exact":
            return (
              <ComposerExactRow
                key={field.id}
                position={index + 1}
                count={count}
                slug={want.slug}
                version={want.version}
                shown={display.collections.get(want.slug)}
                stepper={stepper}
                onVersion={(version) => setWant(index, { ...want, version })}
                onRemove={() => remove(index)}
              />
            );
          case "range":
            return (
              <ComposerRangeRow
                key={field.id}
                position={index + 1}
                count={count}
                ranges={want.ranges}
                version={want.version}
                error={
                  form.getFieldState(`options.${option}.${index}.ranges`, formState).error?.message
                }
                rangeErrors={want.ranges.map(
                  (_, range) =>
                    form.getFieldState(`options.${option}.${index}.ranges.${range}`, formState)
                      .error?.message,
                )}
                stepper={stepper}
                offersNote={index === firstRange}
                onChange={(ranges) => setWant(index, { ...want, ranges })}
                onVersion={(version) => setWant(index, { ...want, version })}
                onRemove={() => remove(index)}
              />
            );
          case "choice":
            return (
              <ComposerChoiceRow
                key={field.id}
                position={index + 1}
                count={count}
                options={want.options}
                once={closing !== undefined}
                collections={display.collections}
                stepper={stepper}
                onChange={(options) => setWant(index, { ...want, options })}
                onCollection={onCollection}
                onRemove={() => remove(index)}
              />
            );
        }
      })}

      {searching && (
        <ComposerExactSearch onPick={pickCollection} onClose={() => setSearching(false)} />
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!roomForRow}
          aria-expanded={searching}
          onClick={() => setSearching(true)}
          className="border border-dashed border-input max-md:h-10 max-md:flex-1"
        >
          <IconPlus />
          {m.listing_composer_add_exact()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!roomForRow}
          onClick={() => addRow({ kind: "choice", options: [], count: 1 })}
          className="border border-dashed border-input max-md:h-10 max-md:flex-1"
        >
          <IconPlus />
          {m.listing_composer_add_choice()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!roomForRow}
          onClick={() => addRow({ kind: "range", ranges: [{}], count: 1 })}
          className="border border-dashed border-input max-md:h-10 max-md:flex-1"
        >
          <IconPlus />
          {m.listing_composer_add_range()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={paymentDisabled}
          onClick={addPayment}
          className="border border-dashed border-amber-500/55 max-md:hidden"
        >
          <IconPlus />
          {m.listing_detail_kind_payment()}
        </Button>
      </div>
      {!roomForRow && (
        <p className="text-xs text-muted-foreground">{m.listing_composer_wants_full()}</p>
      )}
      {onRemoveOption !== undefined &&
        closing !== undefined &&
        unitSize !== undefined &&
        totalWanted(wants) > 0 && (
          <OptionRatio
            unitSize={unitSize}
            trades={trades}
            stepper={<PerTradeStepper form={form} option={option} split={{ wants, trades }} />}
          />
        )}
    </div>
  );
}

/**
 * One option's side of the ratio, among several: what each trade giving it takes of the poster's,
 * which the Ratio control steps for every option, against how much of the option it brings, and how
 * many trades fill it.
 */
function OptionRatio({
  unitSize,
  trades,
  stepper,
}: {
  unitSize: number;
  trades: number;
  /** steps how much of the option each trade brings (PerTradeStepper) */
  stepper: ReactNode;
}) {
  return (
    <div className="-mx-3 -mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-b-lg border-t border-cosmo/30 bg-cosmo/5 px-3 py-2">
      <span className="text-xxs font-medium tracking-widest text-cosmo uppercase dark:text-cosmo-text">
        {m.listing_composer_each_trade()}
      </span>
      <span className="flex items-center gap-2 font-bold tabular-nums">
        <span className="text-teal-700 dark:text-teal-500">{unitSize}</span>
        <span aria-hidden className="font-normal text-muted-foreground">
          :
        </span>
        {stepper}
      </span>
      <span className="text-xs text-muted-foreground first-letter:uppercase">
        {m.listing_composer_up_to_trades({ count: trades })}
      </span>
    </div>
  );
}
