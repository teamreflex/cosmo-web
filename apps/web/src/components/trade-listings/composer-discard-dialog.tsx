import { m } from "@/i18n/messages";
import type { ComposerMode } from "@/lib/universal/trade-listing-form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";

/**
 * Asks before closing the composer throws away what the poster entered.
 */
export default function ComposerDiscardDialog({
  mode,
  open,
  pending,
  onOpenChange,
  onDiscard,
}: {
  mode: ComposerMode;
  open: boolean;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {mode.kind === "create"
              ? m.listing_composer_discard_title_create()
              : m.listing_composer_discard_title_edit()}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {m.listing_composer_discard_description()}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{m.listing_composer_discard_keep()}</AlertDialogCancel>
          <AlertDialogAction
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={onDiscard}
          >
            {m.listing_composer_discard_confirm()}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
