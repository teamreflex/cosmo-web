import { m } from "@/i18n/messages";
import type { LinkedCosmo } from "@/lib/universal/cosmo-accounts";
import { cn } from "@/lib/utils";
import { type ReactNode, type Ref, useId } from "react";
import { Badge } from "../ui/badge";
import { Field, FieldDescription, FieldLabel } from "../ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

type Props = {
  /** the viewer's linked accounts, primary first */
  accounts: readonly LinkedCosmo[];
  /** the picked account's address as stored */
  value: string;
  onChange: (address: string) => void;
  label: ReactNode;
  /** why the account can't change, shown under the select while it's disabled */
  fixed?: ReactNode;
  /** held for a moment, as while an offer from the account is being sent */
  disabled?: boolean;
  /** the select's trigger, for moving focus to it */
  ref?: Ref<HTMLButtonElement>;
  className?: string;
};

/**
 * Which of the viewer's linked COSMO accounts a listing is posted from or a
 * claim gives from, primary first. A viewer with one account sees nothing,
 * since that account is the only choice.
 */
export default function AccountPicker({
  accounts,
  value,
  onChange,
  label,
  fixed,
  disabled = false,
  ref,
  className,
}: Props) {
  const id = useId();
  const hintId = useId();
  if (accounts.length < 2) return null;

  return (
    <Field
      orientation="horizontal"
      data-disabled={fixed !== undefined}
      className={cn("flex-wrap gap-x-3 gap-y-1.5", className)}
    >
      <FieldLabel
        htmlFor={id}
        className="text-xxs font-medium tracking-widest text-muted-foreground uppercase"
      >
        {label}
      </FieldLabel>
      <Select
        value={value}
        items={accounts.map((account) => ({
          value: account.address,
          label: account.username,
        }))}
        disabled={disabled || fixed !== undefined}
        // re-picking the same account would clear the picks for nothing
        onValueChange={(next) => {
          if (next !== null && next !== value) onChange(next);
        }}
      >
        {/* on phones the trigger takes the row beside its label, so a name only truncates when it can't fit */}
        <SelectTrigger
          ref={ref}
          id={id}
          aria-describedby={fixed === undefined ? undefined : hintId}
          className="h-9 min-w-0 flex-[999_1_0%] sm:max-w-64 sm:flex-none"
        >
          <img
            src="/cosmo.webp"
            alt=""
            className="aspect-square size-5 shrink-0 rounded-sm"
          />
          {/* the trigger lays its value out as flex, so the name truncates in a span of its own */}
          <SelectValue className="min-w-0">
            <span className="truncate">
              {accounts.find((account) => account.address === value)?.username}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="w-auto max-w-(--available-width) min-w-(--anchor-width)">
          {accounts.map((account) => (
            <SelectItem
              key={account.address}
              value={account.address}
              label={account.username}
            >
              <span className="truncate">{account.username}</span>
              {account.isPrimary && (
                <Badge variant="pill">{m.account_cosmo_primary()}</Badge>
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {fixed !== undefined && (
        <FieldDescription id={hintId} className="basis-full text-xs">
          {fixed}
        </FieldDescription>
      )}
    </Field>
  );
}
