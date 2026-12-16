import AddMissingMenu from "@/components/grid/add-missing-menu";
import IncludeTokensDialog from "@/components/grid/include-tokens-dialog";
import ListMissingButton from "@/components/grid/list-missing-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useProfileLocks } from "@/hooks/use-profile";
import { m } from "@/i18n/messages";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import type { EditionLedger } from "@/lib/universal/grid";
import {
  applyGridOverrides,
  deficitsFor,
  excludeLockedTokens,
  lockedCountFor,
} from "@/lib/universal/grid";
import { cn } from "@/lib/utils";
import {
  IconArrowRight,
  IconLock,
  IconLockOpen,
  IconMinus,
  IconPlus,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";

type Props = {
  member: string;
  season: string;
  edition: EditionLedger;
  isOwner: boolean;
};

const editionLabels = {
  1: m.grid_edition_1,
  2: m.grid_edition_2,
  3: m.grid_edition_3,
};

/**
 * One edition of a season: what it can complete and what it is short of for the target, each
 * number's card over its count, the two rewards, and under them what to do about the missing
 * ones and what to count as usable.
 */
export default function GridEditionRow(props: Props) {
  const [includeOpen, setIncludeOpen] = useState(false);
  // the overrides: non-transferable copies counted as usable, view-local and reset with the season
  const [includedTokenIds, setIncludedTokenIds] = useState<Set<string>>(
    new Set(),
  );
  // extra grids planned beyond the next one, view-local like overrides
  const [extraGrids, setExtraGrids] = useState(0);
  // hold back locked copies from the count, view-local like overrides
  const [excludeLocked, setExcludeLocked] = useState(false);

  const lockedObjekts = useProfileLocks();
  const lockedSet = useMemo(() => new Set(lockedObjekts), [lockedObjekts]);
  const lockedCandidates = lockedCountFor(props.edition, lockedSet);

  const overridden = applyGridOverrides(props.edition, includedTokenIds);
  const edition = excludeLocked
    ? excludeLockedTokens(overridden, lockedSet)
    : overridden;

  const target = edition.completable + 1 + extraGrids;
  const deficits = deficitsFor(edition.numbers, target);
  const totalNeeded = deficits.reduce((acc, d) => acc + d.needed, 0);
  const neededByNo = new Map(deficits.map((d) => [d.collectionNo, d.needed]));
  const missing =
    extraGrids === 0
      ? m.grid_missing_for_next({ count: totalNeeded.toString() })
      : m.grid_missing_for_target({
          count: totalNeeded.toString(),
          target: target.toString(),
        });

  const candidates = edition.numbers.reduce(
    (acc, pool) => acc + pool.nonTransferable.length,
    0,
  );

  /**
   * Eight columns from tablets up, whether the edition takes eight numbers or four, so a card
   * is as wide in either. Beside the rewards, four numbers take only the room they need.
   * Both widths cap a card at 26 with gaps of 3, the width a reward takes at `xl`.
   */
  const columns = cn(
    "sm:max-w-229 sm:grid-cols-8",
    edition.numbers.length <= 4 && "xl:max-w-113 xl:grid-cols-4",
  );

  const stepper = {
    value: target,
    canDecrement: extraGrids > 0,
    canIncrement: target < 99,
    onStep: (delta: number) => setExtraGrids((n) => n + delta),
  };

  function toggleToken(tokenId: string) {
    setIncludedTokenIds((prev) => {
      const next = new Set(prev);
      if (next.has(tokenId)) next.delete(tokenId);
      else next.add(tokenId);
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-4 border-t border-border py-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h4 className="text-lg font-semibold">
          {editionLabels[edition.edition]()}
        </h4>
        <Badge
          variant={edition.completable > 0 ? "default" : "secondary"}
          className="tabular-nums max-sm:ml-auto"
        >
          {m.grid_completable({ count: edition.completable.toString() })}
        </Badge>
        <span
          className={cn(
            "text-sm max-sm:w-full",
            // one card short is the row worth acting on
            totalNeeded === 1 ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {missing}
        </span>
        <TargetStepper {...stepper} className="ml-auto max-sm:hidden" />
      </div>

      <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
        <div
          className={cn(
            "grid min-w-0 grid-cols-4 gap-x-2 gap-y-3 sm:gap-3 xl:flex-1",
            columns,
          )}
        >
          {edition.numbers.map((pool) => (
            <GridCard
              key={pool.collectionNo}
              label={pool.collectionNo}
              image={getObjektFrontImageUrl(pool, "xs")}
              alt={`${props.season} ${props.member} ${pool.collectionNo}`}
              count={pool.usable}
              needed={
                extraGrids > 0 ? (neededByNo.get(pool.collectionNo) ?? 0) : 0
              }
              title={`${pool.usable}/${pool.total}`}
            />
          ))}
        </div>

        <IconArrowRight className="mt-17 hidden size-5 shrink-0 text-muted-foreground xl:block" />

        <div className="flex flex-col gap-2">
          <div
            className={cn(
              // under the numbers the rewards keep their columns, so both rows' cards match
              columns,
              "grid grid-cols-4 gap-2 sm:gap-3 xl:flex xl:max-w-none",
            )}
          >
            {edition.rewards.map((reward) => (
              <GridCard
                key={reward.collectionNo}
                className="xl:w-26"
                label={`${reward.collectionNo}Z`}
                image={
                  reward.collection === null
                    ? null
                    : getObjektFrontImageUrl(reward.collection, "xs")
                }
                alt={`${props.season} ${props.member} ${reward.collectionNo}Z`}
                count={reward.owned}
                reward
              />
            ))}
            <TargetStepper
              {...stepper}
              large
              className="col-span-2 flex-col items-end sm:hidden"
            />
          </div>
          <span className="text-xs text-muted-foreground">
            {m.grid_reward_note()}
          </span>
        </div>
      </div>

      {(props.isOwner || candidates > 0 || lockedCandidates > 0) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {props.isOwner && (
            <>
              <AddMissingMenu deficits={deficits} label={missing} />
              <ListMissingButton numbers={edition.numbers} target={target} />
            </>
          )}

          {(candidates > 0 || lockedCandidates > 0) && (
            <div className="flex flex-col gap-2 sm:ml-auto sm:flex-row">
              {candidates > 0 && (
                <Button
                  variant="outline"
                  className="max-sm:h-10"
                  onClick={() => setIncludeOpen(true)}
                >
                  <IconLockOpen />
                  {m.grid_include_nontransferable()} ({candidates})
                </Button>
              )}

              {lockedCandidates > 0 && (
                <Button
                  variant={excludeLocked ? "default" : "outline"}
                  className="max-sm:h-10"
                  aria-pressed={excludeLocked}
                  onClick={() => setExcludeLocked((v) => !v)}
                >
                  {excludeLocked ? <IconLock /> : <IconLockOpen />}
                  {excludeLocked
                    ? m.grid_excluding_locked()
                    : m.grid_including_locked()}{" "}
                  ({lockedCandidates})
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {candidates > 0 && (
        <IncludeTokensDialog
          open={includeOpen}
          onOpenChange={setIncludeOpen}
          member={props.member}
          season={props.season}
          edition={props.edition}
          includedTokenIds={includedTokenIds}
          onToggleToken={toggleToken}
        />
      )}
    </div>
  );
}

/**
 * How many grids the row plans for. It sits in the row's heading, and on phones beside the
 * rewards, where its larger buttons have room.
 */
function TargetStepper(props: {
  value: number;
  canDecrement: boolean;
  canIncrement: boolean;
  onStep: (delta: number) => void;
  large?: boolean;
  className?: string;
}) {
  const size = props.large ? "icon-lg" : "icon";

  return (
    <div className={cn("flex items-center gap-2.5", props.className)}>
      <span className="text-sm text-muted-foreground">{m.grid_target()}</span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size={size}
          aria-label={m.grid_target_decrease()}
          disabled={!props.canDecrement}
          onClick={() => props.onStep(-1)}
        >
          <IconMinus />
        </Button>
        <span className="min-w-7 text-center font-mono text-lg font-semibold tabular-nums">
          {props.value}
        </span>
        <Button
          variant="outline"
          size={size}
          aria-label={m.grid_target_increase()}
          disabled={!props.canIncrement}
          onClick={() => props.onStep(1)}
        >
          <IconPlus />
        </Button>
      </div>
    </div>
  );
}

/**
 * A number's or a reward's card over its label and count. A missing number says so in place of
 * a count, and a number the target needs more of says how many under it.
 */
function GridCard(props: {
  label: string;
  image: string | null;
  alt: string;
  count: number;
  // a reward not held is only dimmed, where a number not held is missing
  reward?: boolean;
  needed?: number;
  title?: string;
  className?: string;
}) {
  const needed = props.needed ?? 0;
  const dim = props.count === 0;
  const missing = dim && !props.reward;

  return (
    <div
      // the card's corner radius is measured against this box
      className={cn(
        "@container flex min-w-0 flex-col gap-1.5",
        props.className,
      )}
      title={props.title}
    >
      <div
        className={cn(
          // border is always present so toggling missing state doesn't shift layout
          "aspect-photocard overflow-hidden rounded-photocard border border-dashed border-transparent bg-secondary",
          missing ? "border-destructive/60" : dim && "border-border",
        )}
      >
        {props.image !== null && (
          <img
            src={props.image}
            alt={props.alt}
            loading="lazy"
            className={cn(
              "size-full object-cover",
              dim && "opacity-35 grayscale",
            )}
          />
        )}
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-1">
        <span className="font-mono text-sm font-semibold">{props.label}</span>
        {missing ? (
          <span className="text-xs font-semibold text-destructive">
            {m.progress_missing()}
          </span>
        ) : (
          <span
            className={cn(
              "font-mono text-sm font-semibold tabular-nums",
              dim && "text-muted-foreground",
            )}
          >
            ×{props.count}
          </span>
        )}
      </div>

      {needed > 0 && (
        <span className="font-mono text-xs text-destructive tabular-nums">
          {m.grid_needed({ count: needed.toString() })}
        </span>
      )}
    </div>
  );
}
