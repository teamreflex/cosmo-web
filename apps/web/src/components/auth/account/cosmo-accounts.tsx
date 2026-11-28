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
import { useInvalidateLinks } from "@/hooks/use-invalidate-links";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { env } from "@/lib/env/client";
import { $setPrimaryCosmo, $unlinkCosmo } from "@/lib/functions/auth";
import { cosmoUnlinkQuery } from "@/lib/queries/account";
import { tradesKey } from "@/lib/queries/trades";
import {
  type LinkedCosmo,
  MAX_COSMO_LINKS,
  type UnlinkBlocker,
} from "@/lib/universal/cosmo-accounts";
import { isExpectedError } from "@/lib/universal/errors/expected";
import { cn } from "@/lib/utils";
import { IconUnlink } from "@tabler/icons-react";
import {
  QueryErrorResetBoundary,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Suspense, useId, useState } from "react";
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
  if (accounts.length === 0) {
    return (
      <div className="flex items-center justify-between gap-3 px-4 py-4 sm:gap-6 sm:px-6">
        <span className="text-sm text-muted-foreground">
          {m.account_cosmo_empty()}
        </span>
        <LinkCosmo />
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
          label={m.link_cosmo_another()}
          disabled={accounts.length >= MAX_COSMO_LINKS}
        />
      </div>
    </>
  );
}

type RowProps = {
  account: LinkedCosmo;
  // the only link, which may be unlinked although it is the primary
  alone: boolean;
};

/**
 * One linked account: its name and full address, then Make primary and
 * Unlink. On a phone the address takes its own line and the buttons stretch
 * below it. The primary can't be unlinked while other accounts are linked.
 */
function CosmoAccountRow({ account, alone }: RowProps) {
  const hintId = useId();
  const invalidateLinks = useInvalidateLinks();
  const makePrimary = useMutation({
    mutationFn: () => $setPrimaryCosmo({ data: { address: account.address } }),
    onSuccess: async () => {
      toast.success(
        m.account_cosmo_primary_switched({ name: account.username }),
      );
      // Make primary stays pending until the list no longer shows it
      await invalidateLinks();
    },
    onError: (error) => toast.error(formatError(error)),
  });
  const locked = account.isPrimary && !alone;

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-y-0 sm:px-6">
      <img
        className="size-9 shrink-0 rounded-md ring ring-border sm:row-span-2 dark:ring-0"
        src="/cosmo.webp"
        alt={m.common_cosmo()}
      />
      <div className="flex min-w-0 items-center gap-2 sm:self-end">
        <Link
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
            onClick={() => makePrimary.mutate()}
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
          <UnlinkCosmo account={account} />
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
function UnlinkCosmo({ account }: { account: LinkedCosmo }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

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
              fallbackRender={({ error }) => (
                <CheckFailed name={account.username} error={error} />
              )}
            >
              <Suspense fallback={<Pending name={account.username} />}>
                <UnlinkContent
                  account={account}
                  onPendingChange={setPending}
                  onClose={() => setOpen(false)}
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
  onClose: () => void;
};

/**
 * Mounted only while the dialog is open, so each open checks again.
 */
function UnlinkContent({
  account,
  onPendingChange,
  onClose,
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
      await invalidateLinks();
    },
    onError: (error) => toast.error(formatError(error)),
  });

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
          onClick={() => unlink.mutate()}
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
