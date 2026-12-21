import CreateBinderDialog from "@/components/binders/create-binder-dialog";
import { useAddToBinder } from "@/hooks/use-add-to-binder";
import { m } from "@/i18n/messages";
import { binderMenuQuery } from "@/lib/queries/binders";
import type { BinderMenuItem } from "@/lib/universal/binders";
import { IconPlus } from "@tabler/icons-react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { Suspense, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { SheetItem, SheetNote } from "./overlay-sheet";

type Props = {
  collectionName: string;
  tokenId: number;
  /** an add landed */
  onDone: () => void;
  /** the sheet steps aside for the new binder dialog */
  onLeave: () => void;
};

/**
 * The owner's binders as the items of an overlay sheet's pane. Picking one drops the objekt into
 * its first empty pocket, and the binders load when the pane first shows.
 */
export default function BinderSheetItems({
  collectionName,
  tokenId,
  onDone,
  onLeave,
}: Props) {
  const [createOpen, setCreateOpen] = useState(false);
  const username = useParams({
    strict: false,
    select: (params) => params.username,
  });
  const add = useAddToBinder({ collectionName, tokenId, onDone });

  return (
    <>
      <ErrorBoundary fallback={<SheetNote>{m.binder_shelf_error()}</SheetNote>}>
        <Suspense
          fallback={<SheetNote loading>{m.common_loading()}</SheetNote>}
        >
          <BinderItems
            tokenId={tokenId}
            pendingId={add.isPending ? add.variables.id : undefined}
            doneId={add.isSuccess ? add.variables.id : undefined}
            onAdd={(binder) => add.mutate(binder)}
            onCreate={
              username === undefined
                ? undefined
                : () => {
                    onLeave();
                    setCreateOpen(true);
                  }
            }
          />
        </Suspense>
      </ErrorBoundary>

      {username !== undefined && (
        <CreateBinderDialog
          username={username}
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={(binder) => add.mutate(binder)}
        />
      )}
    </>
  );
}

type BinderItemsProps = {
  tokenId: number;
  pendingId: string | undefined;
  doneId: string | undefined;
  onAdd: (binder: BinderMenuItem) => void;
  onCreate: (() => void) | undefined;
};

function BinderItems({
  tokenId,
  pendingId,
  doneId,
  onAdd,
  onCreate,
}: BinderItemsProps) {
  const { data: binders } = useSuspenseQuery(binderMenuQuery(tokenId));

  // with no binders yet, the objekt goes into the one made here
  if (binders.length === 0) {
    return (
      <>
        <SheetNote>{m.binder_add_none()}</SheetNote>
        {onCreate !== undefined && (
          <SheetItem
            label={m.binder_new()}
            lead={<IconPlus className="size-3 shrink-0 @card-wide:size-3.5" />}
            status="leaves"
            onClick={onCreate}
          />
        )}
      </>
    );
  }

  return binders.map((binder) => (
    <SheetItem
      key={binder.id}
      label={binder.name}
      aria-label={
        binder.holding === null
          ? m.binder_add_named({ name: binder.name })
          : undefined
      }
      lead={
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-[2px] outline outline-(--objekt-text-color)/40"
          style={{ backgroundColor: binder.colour }}
        />
      }
      status={
        binder.id === doneId
          ? "done"
          : binder.id === pendingId
            ? "pending"
            : binder.holding === null
              ? "idle"
              : "held"
      }
      onClick={() => {
        if (pendingId === undefined && doneId === undefined) onAdd(binder);
      }}
    />
  ));
}
