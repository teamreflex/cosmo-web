import { m } from "@/i18n/messages";
import { formatAmount } from "@/lib/client/trade-listings";
import type { ListingAt } from "@/lib/universal/trade-listings";
import type { TradeSide } from "@apollo/database/web/types";
import {
  amountSchema,
  type ListingPayment,
  MAX_PAYMENT_AMOUNT,
  toNumeric,
} from "@apollo/trades/payment";
import { useId } from "react";
import { Label } from "../ui/label";
import { AmountField } from "./composer-payment";
import { PaymentBox } from "./want-label";

type Props = {
  payment: ListingPayment;
  /** the side naming the amount, whose label says whether they pay it or are paid it */
  viewer: TradeSide;
  units: number;
  amount: string;
  invalid: boolean;
  onChange: (amount: string) => void;
};

/**
 * The amount offered per unit on a listing whose payment takes offers, its placeholder the asking
 * price when there is one, with the total for every unit the offer takes.
 * It reads as the viewer's offer when they pay it and as their price when they are paid it.
 */
export default function OfferAmount({
  payment,
  viewer,
  units,
  amount,
  invalid,
  onChange,
}: Props) {
  const id = useId();
  const reasonId = useId();
  const parsed = amountSchema.safeParse(amount);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Label htmlFor={id}>
          {payment.side === viewer
            ? m.listing_offer_amount()
            : m.listing_offer_amount_price()}
        </Label>
        <AmountField
          id={id}
          currency={payment.currency}
          amount={amount}
          placeholder={
            payment.amount === null
              ? m.listing_composer_payment_amount()
              : toNumeric(payment.amount)
          }
          aria-invalid={invalid}
          aria-describedby={invalid ? reasonId : undefined}
          onChange={onChange}
          className="w-28"
        />
        {units > 1 && (
          <span className="text-muted-foreground">
            {parsed.success
              ? m.listing_offer_amount_total({
                  count: units,
                  amount: formatAmount(parsed.data, payment.currency),
                  total: formatAmount(parsed.data * units, payment.currency),
                })
              : m.listing_detail_payment_each()}
          </span>
        )}
      </div>
      {invalid && (
        <p id={reasonId} className="text-xs text-destructive">
          {m.listing_offer_amount_invalid({
            max: formatAmount(MAX_PAYMENT_AMOUNT, payment.currency),
          })}
        </p>
      )}
    </div>
  );
}

/**
 * The payment `sender` sends, `to` the claimer or `from` the poster: the amount `viewer` names
 * while `proposing`, else the payment the trade records for the units, in its own currency.
 * Nothing on the other side, or without a payment.
 */
export function ProposedPayment({
  listing,
  sender,
  viewer,
  units,
  proposing,
  amount,
  invalid,
  onAmount,
}: {
  listing: ListingAt;
  sender: TradeSide;
  viewer: TradeSide;
  units: number;
  proposing: boolean;
  amount: string;
  invalid: boolean;
  onAmount: (amount: string) => void;
}) {
  if (listing.payment?.side !== sender) return null;
  return proposing ? (
    <OfferAmount
      payment={listing.payment}
      viewer={viewer}
      units={units}
      amount={amount}
      invalid={invalid}
      onChange={onAmount}
    />
  ) : (
    <PaymentBox
      payment={listing.payment}
      units={units}
      perUnit={listing.units.kind === "buy"}
      accepting
      className="px-3 py-2.5"
    />
  );
}
