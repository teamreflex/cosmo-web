import LinkCosmo from "@/components/auth/link-cosmo";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { env } from "@/lib/env/client";
import { $setPrimaryCosmo, $unlinkCosmo } from "@/lib/functions/auth";
import { cosmoUnlinkQuery } from "@/lib/queries/account";
import { currentAccountQuery } from "@/lib/queries/core";
import { feedbackPrefix } from "@/lib/queries/feedback";
import { tradeListingKey } from "@/lib/queries/trade-listings";
import { tradesKey } from "@/lib/queries/trades";
import {
  type LinkedCosmo,
  MAX_COSMO_LINKS,
  type UnlinkBlocker,
} from "@/lib/universal/cosmo-accounts";
import type { AccountErrorCode } from "@/lib/universal/errors/accounts";
import type { AuthErrorCode } from "@/lib/universal/errors/auth";
import { isExpectedError } from "@/lib/universal/errors/expected";
import { cn } from "@/lib/utils";
import { IconUnlink } from "@tabler/icons-react";
import {
  QueryErrorResetBoundary,
  type UseMutateFunction,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { toast } from "sonner";
import DeletionBlockerRows from "./deletion-blockers";

type Props = {
  // every link, primary first
  accounts: LinkedCosmo[];
};

/**
 * The COSMO section's rows: one per linked account, then how many are linked
 * beside the button that links another.
 */
export default function CosmoAccounts({ accounts }: Props) {
  // where focus goes once an unlinked account's row is gone
  const linkButton = useRef<HTMLButtonElement>(null);
  // the empty state's button, which mounts only once the last account is gone
  const emptyLinkButton = useRef<HTMLButtonElement>(null);
  const focusEmpty = useRef(false);
  // the last unlink may refresh the list before or after it hands focus over
  useEffect(() => {
    if (focusEmpty.current && emptyLinkButton.current !== null) {
      focusEmpty.current = false;
      emptyLinkButton.current.focus();
    }
  });

  if (accounts.length === 0) {
    return (
      <div className="flex items-center justify-between gap-3 px-4 py-4 sm:gap-6 sm:px-6">
        <span className="text-sm text-muted-foreground">
          {m.account_cosmo_empty()}
        </span>
        <LinkCosmo ref={emptyLinkButton} />
      </div>
    );
  }

  return (
    <>
      {accounts.map((account) => (
        <CosmoAccountRow
          key={account.address}
          account={account}
          alone={accounts.length === 1}
          onUnlinked={() => {
            if (accounts.length > 1) linkButton.current?.focus();
            else if (emptyLinkButton.current !== null) {
              emptyLinkButton.current.focus();
            } else focusEmpty.current = true;
          }}
        />
      ))}
      <div className="flex items-center justify-between gap-3 px-4 py-4 sm:gap-6 sm:px-6">
        <span className="text-sm text-muted-foreground">
          {m.account_cosmo_count({
            count: accounts.length,
            max: MAX_COSMO_LINKS,
          })}
        </span>
        <LinkCosmo
          ref={linkButton}
          label={m.link_cosmo_another()}
          disabled={accounts.length >= MAX_COSMO_LINKS}
        />
      </div>
    </>
  );
}

/**
 * Refreshes everything that names the viewer by their links: the current
 * account, the root loader, profiles cached with the old links, and the
 * feedback totals their links sum to.
 */
function useInvalidateLinks() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return async () => {
    queryClient.removeQueries({ queryKey: ["target-account"] });
    await queryClient.invalidateQueries({
      queryKey: currentAccountQuery.queryKey,
    });
    // a link's ratings count towards its user's total
    await queryClient.invalidateQueries({ queryKey: feedbackPrefix });
    await router.invalidate();
  };
}

/**
 * Starts a mutation that takes no variables once per click: a second click
 * before the pending state renders sends nothing, as in ConfirmActionDialog.
 */
function useSubmitOnce(mutate: UseMutateFunction) {
  const submitting = useRef(false);
  return () => {
    if (submitting.current) return;
    submitting.current = true;
    mutate(undefined, {
      onSettled: () => {
        submitting.current = false;
      },
    });
  };
}

/**
 * The unlink check refused because the account was unlinked elsewhere, such
 * as in another tab.
 */
function isUnlinkedElsewhere(error: Error) {
  return error.message === ("cosmo_not_linked" satisfies AuthErrorCode);
}

/**
 * The unlink was refused because the account became the primary elsewhere,
 * such as in another tab, which the list shown here doesn't know yet.
 */
function isPrimaryElsewhere(error: Error) {
  return error.message === ("cosmo_primary_unlink" satisfies AccountErrorCode);
}

type RowProps = {
  account: LinkedCosmo;
  // the only link, which may be unlinked although it is the primary
  alone: boolean;
  // runs once the row's account is unlinked and the list refreshed
  onUnlinked: () => void;
};

/**
 * One linked account: its name and full address, then Make primary and
 * Unlink. On a phone the address takes its own line and the buttons stretch
 * below it. The primary can't be unlinked while other accounts are linked.
 */
function CosmoAccountRow({ account, alone, onUnlinked }: RowProps) {
  const hintId = useId();
  // where focus goes once Make primary, which had it, is gone
  const accountLink = useRef<HTMLAnchorElement>(null);
  const invalidateLinks = useInvalidateLinks();
  const makePrimary = useMutation({
    mutationFn: () => $setPrimaryCosmo({ data: { address: account.address } }),
    onSuccess: async () => {
      toast.success(
        m.account_cosmo_primary_switched({ name: account.username }),
      );
      await invalidateLinks();
      accountLink.current?.focus();
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
  });
  const submitMakePrimary = useSubmitOnce(makePrimary.mutate);
  const locked = account.isPrimary && !alone;

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-y-0 sm:px-6">
      <img
        className="size-9 shrink-0 rounded-md sm:row-span-2"
        src="/cosmo.webp"
        alt={m.common_cosmo()}
      />
      <div className="flex min-w-0 items-center gap-2 sm:self-end">
        <Link
          ref={accountLink}
          to="/@{$username}"
          params={{ username: account.username }}
          className="truncate text-base font-medium hover:underline"
        >
          {account.username}
        </Link>
        {account.isPrimary && (
          <Badge variant="pill">{m.account_cosmo_primary()}</Badge>
        )}
      </div>
      <span className="col-span-2 font-mono text-xs break-all text-muted-foreground sm:col-span-1 sm:col-start-2 sm:row-start-2 sm:self-start">
        {account.address}
      </span>

      {locked && (
        <p
          id={hintId}
          className="col-span-2 text-xs text-muted-foreground sm:sr-only"
        >
          {m.account_cosmo_primary_unlink_hint()}
        </p>
      )}

      {/* a phone shows the primary's hint in place of its disabled Unlink */}
      <div
        className={cn(
          "col-span-2 flex gap-2 sm:col-span-1 sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:items-center",
          locked && "max-sm:hidden",
        )}
      >
        {!account.isPrimary && (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={makePrimary.isPending}
            aria-label={m.account_cosmo_make_primary_aria({
              name: account.username,
            })}
            onClick={submitMakePrimary}
          >
            {makePrimary.isPending && <Spinner />}
            {m.account_cosmo_make_primary()}
          </Button>
        )}
        {locked ? (
          <Button
            variant="destructive"
            size="icon"
            className="data-disabled:opacity-50"
            disabled
            focusableWhenDisabled
            title={m.account_cosmo_primary_unlink_hint()}
            aria-label={m.account_cosmo_unlink_aria({ name: account.username })}
            aria-describedby={hintId}
          >
            <IconUnlink />
          </Button>
        ) : (
          <UnlinkCosmo account={account} onUnlinked={onUnlinked} />
        )}
      </div>
    </div>
  );
}

/**
 * The Unlink button and its dialog, which checks what the unlink would leave
 * behind each time it opens: a confirmation listing what goes with the link,
 * or what blocks it.
 */
function UnlinkCosmo({
  account,
  onUnlinked,
}: {
  account: LinkedCosmo;
  onUnlinked: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  // a refusal showed the list is stale; it refreshes once the dialog closes, which the row may not outlive
  const stale = useRef(false);
  const invalidateLinks = useInvalidateLinks();

  return (
    <AlertDialog
      open={open}
      // the unlink can't be called back, so the dialog waits for its answer
      onOpenChange={(next, details) => {
        if (pending) {
          details.cancel();
          return;
        }
        setOpen(next);
        if (!next && stale.current) {
          stale.current = false;
          void invalidateLinks();
        }
      }}
    >
      <AlertDialogTrigger
        render={
          <Button
            variant="destructive"
            size="icon"
            className="max-sm:h-11 max-sm:w-auto max-sm:flex-1"
            aria-label={m.account_cosmo_unlink_aria({ name: account.username })}
          />
        }
      >
        <IconUnlink className="max-sm:hidden" />
        <span className="sm:hidden">{m.account_cosmo_unlink()}</span>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <QueryErrorResetBoundary>
          {({ reset }) => (
            <ErrorBoundary
              onReset={reset}
              // unlinked elsewhere: there is nothing to confirm, so the list refreshes instead
              onError={async (error) => {
                if (!isExpectedError(error)) return;
                if (isPrimaryElsewhere(error)) stale.current = true;
                if (!isUnlinkedElsewhere(error)) return;
                setOpen(false);
                await invalidateLinks();
                onUnlinked();
              }}
              fallbackRender={({ error }) =>
                isExpectedError(error) && isUnlinkedElsewhere(error) ? (
                  <Pending name={account.username} />
                ) : (
                  <CheckFailed name={account.username} error={error} />
                )
              }
            >
              <Suspense fallback={<Pending name={account.username} />}>
                <UnlinkContent
                  account={account}
                  onPendingChange={setPending}
                  onStale={() => {
                    stale.current = true;
                  }}
                  onClose={() => setOpen(false)}
                  onUnlinked={onUnlinked}
                />
              </Suspense>
            </ErrorBoundary>
          )}
        </QueryErrorResetBoundary>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type UnlinkContentProps = {
  account: LinkedCosmo;
  onPendingChange: (pending: boolean) => void;
  // the refusal showed the list is stale
  onStale: () => void;
  onClose: () => void;
  onUnlinked: () => void;
};

/**
 * Mounted only while the dialog is open, so each open checks again.
 */
function UnlinkContent({
  account,
  onPendingChange,
  onStale,
  onClose,
  onUnlinked,
}: UnlinkContentProps) {
  const { data: check } = useSuspenseQuery(cosmoUnlinkQuery(account.address));
  const queryClient = useQueryClient();
  const invalidateLinks = useInvalidateLinks();
  const unlink = useMutation({
    mutationFn: () => $unlinkCosmo({ data: { address: account.address } }),
    onMutate: () => onPendingChange(true),
    onSettled: () => onPendingChange(false),
    onSuccess: async (result) => {
      if (result.status === "blocked") {
        return;
      }

      toast.success(m.cosmo_unlink_done({ name: account.username }));
      onClose();
      // the unlink closed the address's pending offers
      void queryClient.invalidateQueries({ queryKey: tradesKey });
      void queryClient.invalidateQueries({ queryKey: tradeListingKey });
      await invalidateLinks();
      onUnlinked();
    },
    onError: (error) => {
      if (isPrimaryElsewhere(error)) onStale();
      toast.error(formatError(error));
    },
  });
  const submitUnlink = useSubmitOnce(unlink.mutate);

  if (check.status === "blocked") {
    return <Blocked name={account.username} blockers={check.blockers} />;
  }
  if (unlink.data?.status === "blocked") {
    return <Blocked name={account.username} blockers={unlink.data.blockers} />;
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {m.cosmo_unlink_title({ name: account.username })}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {m.cosmo_unlink_description({ appName: env.VITE_APP_NAME })}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
        <li>{m.cosmo_unlink_removes_pins()}</li>
        <li>{m.cosmo_unlink_removes_entries()}</li>
        <li>{m.cosmo_unlink_closes_offers()}</li>
        <li>{m.cosmo_unlink_ratings()}</li>
      </ul>
      <AlertDialogFooter>
        <AlertDialogCancel className="max-sm:h-11" disabled={unlink.isPending}>
          {m.common_cancel()}
        </AlertDialogCancel>
        <Button
          variant="destructive"
          className="max-sm:h-11"
          disabled={unlink.isPending}
          onClick={submitUnlink}
        >
          {unlink.isPending && <Spinner />}
          {m.account_cosmo_unlink()}
        </Button>
      </AlertDialogFooter>
    </>
  );
}

function Blocked({
  name,
  blockers,
}: {
  name: string;
  blockers: readonly UnlinkBlocker[];
}) {
  const trades = blockers.some((blocker) => blocker.kind === "live-trades");
  const listings = blockers.some((blocker) => blocker.kind === "open-listings");

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {m.cosmo_unlink_blocked_title({ name })}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {trades && listings
            ? m.cosmo_unlink_blocked_both()
            : trades
              ? m.cosmo_unlink_blocked_trades()
              : m.cosmo_unlink_blocked_listings()}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <DeletionBlockerRows blockers={blockers} />
      <AlertDialogFooter>
        <CloseButton />
      </AlertDialogFooter>
    </>
  );
}

function Pending({ name }: { name: string }) {
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle className="sr-only">
          {m.cosmo_unlink_title({ name })}
        </AlertDialogTitle>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </AlertDialogHeader>
      <AlertDialogFooter>
        <Skeleton className="h-9 w-full max-sm:h-11 sm:w-40" />
      </AlertDialogFooter>
    </>
  );
}

function CheckFailed({ name, error }: { name: string; error: unknown }) {
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{m.cosmo_unlink_title({ name })}</AlertDialogTitle>
      </AlertDialogHeader>
      {/* a genuine failure's message is for Sentry, not the viewer */}
      <p className="text-sm text-destructive">
        {isExpectedError(error)
          ? formatError(error)
          : m.cosmo_unlink_check_failed()}
      </p>
      <AlertDialogFooter>
        <CloseButton />
      </AlertDialogFooter>
    </>
  );
}

function CloseButton() {
  return (
    <AlertDialogCancel className="max-sm:h-11">
      {m.common_close()}
    </AlertDialogCancel>
  );
}
