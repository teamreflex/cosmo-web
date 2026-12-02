import {
  ArtWell,
  FeedbackArt,
  ListingKindArt,
  MatchesArt,
  SendingArt,
  TransfersArt,
  WantExampleArt,
  type WantKind,
} from "@/components/market/market-notice-art";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDismissNotice } from "@/hooks/use-dismiss-notice";
import { m } from "@/i18n/messages";
import { env } from "@/lib/env/client";
import { dismissedNoticesQuery } from "@/lib/queries/market";
import { cn } from "@/lib/utils";
import type { ListingType } from "@apollo/trades/listing";
import { CLAIM_WINDOW, FEEDBACK_WINDOW_DAYS } from "@apollo/trades/timers";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import {
  IconAlertTriangle,
  IconHelp,
  IconLock,
  IconMessageCircle,
  IconProgressCheck,
} from "@tabler/icons-react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useRef, useState } from "react";

const STEPS = [
  TransfersStep,
  WantStep,
  ListingKindStep,
  MatchesStep,
  SendingStep,
  FeedbackStep,
];

const WANT_KINDS = [
  {
    kind: "range",
    label: m.listing_detail_kind_range,
    body: m.market_notice_want_range,
  },
  {
    kind: "choice",
    label: m.listing_detail_kind_choice,
    body: m.market_notice_want_choice,
  },
  {
    kind: "exact",
    label: m.listing_detail_kind_exact,
    body: m.market_notice_want_exact,
  },
] as const satisfies readonly {
  kind: WantKind;
  label: () => string;
  body: typeof m.market_notice_want_range;
}[];

const LISTING_KINDS = [
  {
    kind: "trade",
    label: m.market_notice_listing_trade_tab,
    body: m.market_notice_listing_trade,
  },
  {
    kind: "sell",
    label: m.market_notice_listing_sell_tab,
    body: m.market_notice_listing_sell,
  },
  {
    kind: "buy",
    label: m.market_notice_listing_buy_tab,
    body: m.market_notice_listing_buy,
  },
] as const satisfies readonly {
  kind: ListingType;
  label: () => string;
  body: typeof m.market_notice_listing_trade;
}[];

/**
 * Shown on the market's browsing pages until this browser accepts it: a
 * guide through how trading works, one step at a time. Accepting on the last
 * step is its only way out, and it stays open until the cookie is set. The
 * route loader reads that cookie, so SSR already knows whether it's open.
 */
export default function MarketNotice() {
  const { data: accepted } = useSuspenseQuery({
    ...dismissedNoticesQuery,
    select: (dismissed) => dismissed["market-notice"],
  });
  const mutation = useDismissNotice("market-notice");

  return (
    <AlertDialog open={!accepted}>
      <Guide
        finish={m.market_notice_accept()}
        onFinish={() => mutation.mutate()}
        pending={mutation.isPending}
      />
    </AlertDialog>
  );
}

/**
 * Reopens the market notice's guide after it was accepted. Escape or Done on
 * the last step closes it, and it starts over from the first step each time.
 */
export function MarketNoticeButton() {
  const [open, setOpen] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.market_notice_open()}
            title={m.market_notice_open()}
            className="text-muted-foreground"
          />
        }
      >
        <IconHelp aria-hidden />
      </AlertDialogTrigger>
      <Guide finish={m.common_done()} onFinish={() => setOpen(false)} />
    </AlertDialog>
  );
}

/**
 * The guide's dialog, with its steps inside the popup so they unmount and
 * start over whenever it closes.
 */
function Guide(props: GuideStepsProps) {
  const nextRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialogContent
      initialFocus={nextRef}
      className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-5 data-[size=default]:max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-130"
    >
      <GuideSteps {...props} nextRef={nextRef} />
    </AlertDialogContent>
  );
}

type GuideStepsProps = {
  /**
   * The last step's button label.
   */
  finish: string;
  onFinish: () => void;
  pending?: boolean;
};

function GuideSteps({
  finish,
  onFinish,
  pending = false,
  nextRef,
}: GuideStepsProps & { nextRef: RefObject<HTMLButtonElement | null> }) {
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex gap-1.5">
          {STEPS.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={m.market_notice_step({ step: i + 1 })}
              aria-current={i === step ? "step" : undefined}
              onClick={() => setStep(i)}
              className="flex-1 cursor-pointer py-1.5"
            >
              <span
                className={cn(
                  "block h-1 rounded-full",
                  i <= step ? "bg-foreground" : "bg-foreground/15",
                )}
              />
            </button>
          ))}
        </div>
        <p className="text-xs font-medium text-muted-foreground tabular-nums">
          {m.market_notice_progress({ step: step + 1, total: STEPS.length })}
        </p>
      </div>
      {/**
       * Every step shares one grid cell, so the dialog keeps the tallest
       * one's height. Hidden steps also take opacity-0, because children
       * that transition visibility (the tab triggers) would otherwise linger.
       */}
      <div className="grid grid-cols-[minmax(0,1fr)] overflow-y-auto">
        {STEPS.map((Step, i) => (
          <div
            key={i}
            inert={i !== step}
            className={cn(
              "col-start-1 row-start-1 flex flex-col gap-5",
              i !== step && "invisible opacity-0",
            )}
          >
            <Step active={i === step} />
          </div>
        ))}
      </div>
      <AlertDialogFooter className="flex-row justify-between">
        {step > 0 ? (
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11"
            onClick={() => {
              setStep(step - 1);
              // Back leaves with the first step, so focus moves on rather than dropping to the page
              if (step === 1) nextRef.current?.focus();
            }}
          >
            {m.common_back()}
          </Button>
        ) : (
          <span />
        )}
        <Button
          ref={nextRef}
          type="button"
          className="min-w-24 max-sm:h-11"
          onClick={() => (last ? onFinish() : setStep(step + 1))}
          disabled={pending}
        >
          {pending && <Spinner />}
          {last ? finish : m.market_notice_next()}
        </Button>
      </AlertDialogFooter>
    </>
  );
}

type StepProps = {
  active: boolean;
};

/**
 * A step's title and copy under its illustration. Only the active step's
 * title labels the dialog.
 */
function StepText({
  active,
  title,
  children,
}: StepProps & { title: string; children: ReactNode }) {
  const Title = active ? AlertDialogTitle : "h2";
  return (
    <div className="flex flex-col gap-2">
      <Title className="text-lg font-semibold">{title}</Title>
      {children}
    </div>
  );
}

function Body({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm text-pretty text-muted-foreground">{children}</p>
  );
}

function Strong({ children }: { children?: ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}

// a short point with an icon, for the steps that list a few
function Point({
  icon,
  warning = false,
  children,
}: {
  icon: ReactNode;
  warning?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-2.5">
      <div
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-md bg-muted [&_svg]:size-3.5",
          warning && "bg-amber-500/15 text-amber-700 dark:text-amber-400",
        )}
      >
        {icon}
      </div>
      <Body>{children}</Body>
    </li>
  );
}

function TransfersStep({ active }: StepProps) {
  return (
    <>
      <TransfersArt />
      <StepText active={active} title={m.market_notice_transfers_title()}>
        <Body>{m.market_notice_transfers({ appName: env.VITE_APP_NAME })}</Body>
      </StepText>
    </>
  );
}

function WantStep({ active }: StepProps) {
  const [selected, setSelected] = useState<(typeof WANT_KINDS)[number]>(
    WANT_KINDS[0],
  );

  return (
    <Tabs
      value={selected.kind}
      onValueChange={(value) =>
        setSelected(
          (current) =>
            WANT_KINDS.find((want) => want.kind === value) ?? current,
        )
      }
      className="gap-5"
    >
      <ArtWell className="justify-between gap-3 p-3.5">
        <TabsList
          aria-label={m.market_notice_want_kinds()}
          className="w-full max-w-75"
        >
          {WANT_KINDS.map((want) => (
            <TabsTrigger key={want.kind} value={want.kind}>
              {want.label()}
            </TabsTrigger>
          ))}
        </TabsList>
        {WANT_KINDS.map((want) => (
          <TabsContent key={want.kind} value={want.kind}>
            <WantExampleArt kind={want.kind} />
          </TabsContent>
        ))}
      </ArtWell>
      <StepText active={active} title={m.market_notice_want_title()}>
        <Body>
          <ParaglideMessage
            message={selected.body}
            inputs={{}}
            markup={{ b: Strong }}
          />
        </Body>
        <Body>{m.market_notice_want_mix()}</Body>
      </StepText>
    </Tabs>
  );
}

function ListingKindStep({ active }: StepProps) {
  const [selected, setSelected] = useState<(typeof LISTING_KINDS)[number]>(
    LISTING_KINDS[0],
  );

  return (
    <Tabs
      value={selected.kind}
      onValueChange={(value) =>
        setSelected(
          (current) =>
            LISTING_KINDS.find((listing) => listing.kind === value) ?? current,
        )
      }
      className="gap-5"
    >
      <ArtWell className="justify-between gap-3 p-3.5">
        <TabsList
          aria-label={m.market_notice_listing_kinds()}
          className="w-full max-w-75"
        >
          {LISTING_KINDS.map((listing) => (
            <TabsTrigger key={listing.kind} value={listing.kind}>
              {listing.label()}
            </TabsTrigger>
          ))}
        </TabsList>
        {LISTING_KINDS.map((listing) => (
          <TabsContent key={listing.kind} value={listing.kind}>
            <ListingKindArt kind={listing.kind} />
          </TabsContent>
        ))}
      </ArtWell>
      <StepText active={active} title={m.market_notice_listing_title()}>
        <Body>
          <ParaglideMessage
            message={selected.body}
            inputs={{}}
            markup={{ b: Strong }}
          />
        </Body>
        <Body>{m.market_notice_listing_mix()}</Body>
      </StepText>
    </Tabs>
  );
}

function MatchesStep({ active }: StepProps) {
  return (
    <>
      <MatchesArt />
      <StepText active={active} title={m.market_notice_matches_title()}>
        <Body>
          <ParaglideMessage
            message={m.market_notice_matches}
            inputs={{}}
            markup={{ b: Strong }}
          />
        </Body>
      </StepText>
    </>
  );
}

function SendingStep({ active }: StepProps) {
  return (
    <>
      <SendingArt />
      <StepText
        active={active}
        title={m.market_notice_sending_title({
          hours: CLAIM_WINDOW / 3_600_000,
        })}
      >
        <ul className="flex flex-col gap-2.5">
          <Point icon={<IconMessageCircle />}>
            {m.market_notice_sending_chat()}
          </Point>
          <Point icon={<IconProgressCheck />}>
            {m.market_notice_sending_tracked()}
          </Point>
          <Point icon={<IconAlertTriangle />} warning>
            {m.market_notice_sending_refunds({ appName: env.VITE_APP_NAME })}
          </Point>
          <Point icon={<IconLock />}>
            {m.market_notice_sending_locked({ appName: env.VITE_APP_NAME })}
          </Point>
        </ul>
      </StepText>
    </>
  );
}

function FeedbackStep({ active }: StepProps) {
  return (
    <>
      <FeedbackArt />
      <StepText
        active={active}
        title={m.market_notice_feedback_title({ days: FEEDBACK_WINDOW_DAYS })}
      >
        <Body>{m.market_notice_feedback()}</Body>
      </StepText>
    </>
  );
}
