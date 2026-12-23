import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { m } from "@/i18n/messages";
import { getLocale } from "@/i18n/runtime";
import { env } from "@/lib/env/client";
import { DISCORD_URL } from "@/lib/utils";
import { IconBrandDiscord, IconSpeakerphone } from "@tabler/icons-react";
import { addDays, isWithinInterval, subDays } from "date-fns";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";

export default function UpdateDialog() {
  const [isNew] = useState(() => {
    const latest = updates[0];
    if (!latest) return false;

    const now = new Date();
    return isWithinInterval(latest.date, {
      start: subDays(now, 2),
      end: addDays(now, 2),
    });
  });

  return (
    <AlertDialog>
      <AlertDialogTrigger
        className="relative flex h-7 w-8 items-center justify-center rounded-sm border border-cosmo/40 bg-cosmo/25 shadow-sm transition-colors hover:bg-cosmo/40 lg:h-8 lg:w-9"
        aria-label={m.aria_updates()}
      >
        <IconSpeakerphone className="h-5 w-5 text-cosmo-text/75" />
        {isNew && (
          <span className="absolute top-0 right-0 h-2 w-2 animate-pulse rounded-full bg-red-500" />
        )}
      </AlertDialogTrigger>
      <AlertDialogContent size="lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{m.updates_title({ appName: env.VITE_APP_NAME })}</AlertDialogTitle>
          <AlertDialogDescription className="sr-only">
            {m.updates_title({ appName: env.VITE_APP_NAME })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex flex-col gap-2 text-sm">
          <UpdateList />
        </div>
        <AlertDialogFooter className="sm:justify-between">
          <Button
            variant="discord"
            render={
              <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">
                <IconBrandDiscord />
                <span>Discord</span>
              </a>
            }
          />
          <AlertDialogAction>{m.common_continue()}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Every update by date. Its own component so the dates are only formatted once the dialog opens,
 * rather than on every page load.
 */
function UpdateList() {
  return (
    <Accordion>
      {updates.map((update) => (
        <AccordionItem key={update.date} value={update.date}>
          <AccordionTrigger>
            {new Intl.DateTimeFormat(getLocale(), {
              dateStyle: "long",
              timeZone: "UTC",
            }).format(new Date(update.date))}
          </AccordionTrigger>
          <AccordionContent>
            <ul className="list-inside list-disc">
              {update.changes.map((change, i) => (
                <li key={i}>{change}</li>
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

const updates = [
  {
    date: "2026-12-22",
    changes: [
      "All trade offers can now be countered, not just offers made from have/want list matching",
      "Objekt overlay buttons have been redesigned to better support smaller sizes",
      "Fixed a bug that showed incorrect spin rewards",
    ],
  },
  {
    date: "2026-12-20",
    changes: [
      "Grid progress page has been redesigned, with a new button for creating a market listing out of your spare FCOs, filling in what you need to complete a grid",
      "Profiles now have a search box similar to the collection search, supporting unit names (OEC), S/id numbers (S1, id1) and shortened collections like 'aa101'",
      "The 'any of' trade type selection cap has been increased from 10 to 30",
      "New embed images for: each event, each gravity, profile progress, market listings, objekt links, and for the home, events, gravity, market and stats pages",
    ],
  },
  {
    date: "2026-12-09",
    changes: [
      "Platform has been migrated over to the new network",
      "Payment trades now support PayPal G&S",
      "Unit class objekts are now supported by member filters",
    ],
  },
  {
    date: "2026-12-03",
    changes: [
      "Multiple COSMO accounts are now supported, with a maximum of 5 and one set as primary",
      "Trade listings can be created from any of your linked accounts",
      "Objekt purchases are now collapsed into one transfer row like trades are",
    ],
  },
  {
    date: "2026-11-29",
    changes: [
      "Trades can now be resolved when one side sends the wrong serial",
      "Trades can also be canceled without a staff member if both sides agree",
    ],
  },
  {
    date: "2026-11-28",
    changes: [
      "Market page has been redesigned with better mobile support",
      "My Trades now shows your listings",
      "Feedback is now viewable on profiles",
      "Profile images can now be set from your collection",
      "Objekt backs have a recreated stand-in for those missing the real images",
    ],
  },
];
