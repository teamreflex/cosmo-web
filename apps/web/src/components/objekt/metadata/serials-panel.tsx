import UserAvatar from "@/components/profile/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useObjektSerial } from "@/hooks/use-objekt-serial";
import { m } from "@/i18n/messages";
import { objektSerialQuery } from "@/lib/queries/objekt-queries";
import type {
  SerialLookup,
  SerialObjekt,
  SerialTransfer,
} from "@/lib/universal/objekts";
import { cn } from "@/lib/utils";
import { Addresses, isEqual, padSerial } from "@apollo/util";
import {
  IconChevronDown,
  IconChevronUp,
  IconHeartBroken,
  IconRotate360,
} from "@tabler/icons-react";
import {
  QueryErrorResetBoundary,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Suspense, useDeferredValue } from "react";
import type { ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { useDebounceValue } from "usehooks-ts";
import { MetadataDialogError } from "./common";

type Props = {
  slug: string;
};

export default function SerialsPanel(props: Props) {
  const { serial, setSerial } = useObjektSerial();
  // a serial below 1 is no serial
  const wanted = serial !== undefined && serial > 0 ? serial : undefined;
  const [settled, setSettled] = useDebounceValue(wanted, 300);
  // the serial on show stays up while the next one loads
  const shown = useDeferredValue(settled);

  /**
   * Moves to a serial the lookup named, skipping the debounce that waits out typing.
   */
  function handleStep(target: number) {
    setSerial(target);
    setSettled(target);
    setSettled.flush();
  }

  function handleChange(value: string) {
    const parsed = parseInt(value);
    if (isNaN(parsed)) {
      return;
    }

    setSerial(parsed);
  }

  return (
    <div className="grid w-full grid-cols-[1fr_auto_auto] gap-2">
      <Input
        type="number"
        placeholder={m.objekt_serials_placeholder()}
        value={serial ?? ""}
        onChange={(e) => handleChange(e.target.value)}
      />

      <QueryErrorResetBoundary>
        {({ reset }) => (
          <ErrorBoundary
            onReset={reset}
            resetKeys={[shown]}
            fallbackRender={(fallback) => (
              <>
                <StepButtons onStep={handleStep} />
                <div className="col-span-full">
                  <MetadataDialogError {...fallback} />
                </div>
              </>
            )}
          >
            <Suspense
              fallback={
                <>
                  <StepButtons onStep={handleStep} />
                  {shown !== undefined && <Fallback />}
                </>
              }
            >
              <Lookup
                slug={props.slug}
                serial={shown}
                current={shown === wanted}
                onStep={handleStep}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </QueryErrorResetBoundary>
    </div>
  );
}

type LookupProps = {
  slug: string;
  // undefined when no serial is entered
  serial: number | undefined;
  // false while the input is ahead of the serial on show
  current: boolean;
  onStep: (serial: number) => void;
};

/**
 * The step buttons and the serial's owner and transfers, from one lookup.
 * With no serial entered it reads #1, which tells the first step where to go.
 */
function Lookup({ slug, serial, current, onStep }: LookupProps) {
  const { data } = useSuspenseQuery(objektSerialQuery(slug, serial ?? 1));
  const steps =
    serial === undefined
      ? { previous: null, next: data.objekt ? 1 : data.next }
      : data;

  return (
    <>
      <StepButtons steps={current ? steps : undefined} onStep={onStep} />
      {serial !== undefined && (
        <div
          className={cn(
            "col-span-full transition-opacity",
            !current && "opacity-50",
          )}
        >
          <Content objekt={data.objekt} serial={serial} />
        </div>
      )}
    </>
  );
}

type StepButtonsProps = {
  // undefined while there's no lookup for the serial in the input
  steps?: Pick<SerialLookup, "previous" | "next"> | undefined;
  onStep: (serial: number) => void;
};

function StepButtons({ steps, onStep }: StepButtonsProps) {
  return (
    <>
      <StepButton
        label={m.aria_next_serial()}
        target={steps?.next}
        onStep={onStep}
      >
        <IconChevronUp />
      </StepButton>
      <StepButton
        label={m.aria_previous_serial()}
        target={steps?.previous}
        onStep={onStep}
      >
        <IconChevronDown />
      </StepButton>
    </>
  );
}

type StepButtonProps = {
  label: string;
  // null when no serial exists on this side, undefined while that isn't known yet
  target: number | null | undefined;
  onStep: (serial: number) => void;
  children: ReactNode;
};

function StepButton({ label, target, onStep, children }: StepButtonProps) {
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={label}
      disabled={target === null}
      // stepping onto the first or last serial keeps focus here
      focusableWhenDisabled
      onClick={() => {
        if (target != null) onStep(target);
      }}
      className="data-disabled:pointer-events-none data-disabled:opacity-50"
    >
      {children}
    </Button>
  );
}

function Fallback() {
  return (
    <div className="col-span-full flex flex-col gap-2">
      <Skeleton className="h-16 rounded-lg" />
      <Skeleton className="h-32 rounded-lg" />
    </div>
  );
}

type ContentProps = {
  objekt: SerialObjekt | null;
  serial: number;
};

function Content({ objekt, serial }: ContentProps) {
  if (!objekt) {
    return (
      <div className="flex flex-col items-center justify-center py-4">
        <IconHeartBroken className="size-8" />
        <span className="text-sm font-medium">
          {m.objekt_serials_not_exist({
            serial: padSerial(serial),
          })}
        </span>
      </div>
    );
  }

  const href = objekt.username ? `/@${objekt.username}` : `/@${objekt.address}`;

  return (
    <div className="flex w-full flex-col gap-2">
      {/* owner */}
      <Link
        to={href}
        className="group flex items-center gap-3 rounded-lg bg-secondary/50 p-3 transition-colors hover:bg-secondary/60"
      >
        <UserAvatar
          username={m.objekt_serials_profile_alt()}
          avatar={objekt.avatar}
          className="size-10"
        />
        <div className="flex flex-col">
          <span className="text-xs text-muted-foreground">
            {m.objekt_serials_owner()}
          </span>
          <span className="font-medium group-hover:underline">
            {objekt.username ?? objekt.address.substring(0, 8) + "..."}
          </span>
        </div>
      </Link>

      {/* Transfers section */}
      {objekt.transfers.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <div className="grid grid-cols-[2fr_2fr_2fr] gap-2 border-b bg-secondary/30 px-4 py-2 text-xs font-medium">
            <span>{m.transfer_from()}</span>
            <span>{m.transfer_to()}</span>
            <span className="text-right">{m.transfer_date_header()}</span>
          </div>
          <div className="md:max-h-36 md:overflow-y-auto">
            {objekt.transfers.map((transfer) => (
              <TransferItem key={transfer.id} transfer={transfer} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type TransferItemProps = {
  transfer: SerialTransfer;
};

function TransferItem({ transfer }: TransferItemProps) {
  const timestamp = transfer.timestamp.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: true,
  });

  return (
    <div className="grid h-10 grid-cols-[2fr_2fr_2fr] items-center gap-2 border-b px-4 text-xs transition-colors last:border-b-0 hover:bg-secondary/20">
      <div className="flex items-center gap-2">
        {/* from cosmo */}
        {isEqual(transfer.from, Addresses.NULL) && (
          <img
            src="/cosmo.webp"
            alt={m.common_cosmo()}
            className="aspect-square size-5 shrink-0 rounded-full ring ring-accent"
          />
        )}

        {/* from user */}
        {isEqual(transfer.from, Addresses.SPIN) ? (
          <div className="flex items-center gap-1">
            <IconRotate360 className="size-4" />
            <span className="truncate">{m.transfer_cosmo_spin()}</span>
          </div>
        ) : !isEqual(transfer.from, Addresses.NULL) ? (
          <Link
            to="/@{$username}"
            params={{ username: transfer.fromUsername ?? transfer.from }}
            className="truncate hover:underline"
          >
            {formatAddress(transfer.from, transfer.fromUsername)}
          </Link>
        ) : (
          <span className="truncate">
            {formatAddress(transfer.from, transfer.fromUsername)}
          </span>
        )}
      </div>

      {/* to user */}
      <div className="truncate">
        {isEqual(transfer.to, Addresses.SPIN) ? (
          <div className="flex items-center gap-1">
            <IconRotate360 className="size-4" />
            <span className="truncate">{m.transfer_cosmo_spin()}</span>
          </div>
        ) : !isEqual(transfer.to, Addresses.NULL) ? (
          <Link
            to="/@{$username}"
            params={{ username: transfer.toUsername ?? transfer.to }}
            className="hover:underline"
          >
            {formatAddress(transfer.to, transfer.toUsername)}
          </Link>
        ) : (
          <span>{formatAddress(transfer.to, transfer.toUsername)}</span>
        )}
      </div>

      {/* timestamp */}
      <span className="text-right wrap-break-word text-muted-foreground">
        {timestamp}
      </span>
    </div>
  );
}

function formatAddress(address: string, username: string | null) {
  if (isEqual(address, Addresses.NULL)) {
    return m.common_cosmo();
  }

  if (isEqual(address, Addresses.SPIN)) {
    return m.transfer_cosmo_spin();
  }

  if (username) {
    return username;
  }

  return address.substring(0, 8) + "...";
}
