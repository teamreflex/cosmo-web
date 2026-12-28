import MetadataSheet from "@/components/objekt/metadata-sheet";
import { MetadataDialogContext, type MetadataDialogOptions } from "@/hooks/use-metadata-dialog";
import { useObjektSerial } from "@/hooks/use-objekt-serial";
import { useLocation } from "@tanstack/react-router";
import { useCallback, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

type DialogState = MetadataDialogOptions & {
  slug: string;
};

type Props = {
  children: ReactNode;
};

/**
 * Mounts a single Sheet for objekt metadata at the page level. Consumers call
 * `useMetadataDialog().open(slug)` to display it instead of wrapping each
 * grid item in its own dialog instance.
 */
export function MetadataDialogProvider({ children }: Props) {
  const [state, setState] = useState<DialogState | null>(null);
  const { setSerial, reset } = useObjektSerial();
  const pathname = useLocation({ select: (location) => location.pathname });
  // a link inside the sheet, such as an owner's profile, closes it
  const [openedOn, setOpenedOn] = useState(pathname);
  if (pathname !== openedOn) {
    setOpenedOn(pathname);
    setState(null);
  }
  // the sheet has no trigger for Radix to refocus, so remember what opened it
  const opener = useRef<HTMLElement | null>(null);

  const open = useCallback(
    (slug: string, options?: MetadataDialogOptions) => {
      opener.current =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : null;
      if (options?.target?.type === "serial") {
        setSerial(options.target.serial);
      }
      setState({ slug, ...options });
    },
    [setSerial],
  );

  const close = useCallback(() => {
    setState(null);
    reset();
  }, [reset]);

  // only stable callbacks, so opening the sheet doesn't re-render every consumer
  const value = useMemo(() => ({ open, close, preload: MetadataSheet.preload }), [open, close]);

  return (
    <MetadataDialogContext.Provider value={value}>
      {children}

      <MetadataSheet
        slug={state?.slug}
        target={state?.target}
        isReprint={state?.isReprint}
        open={state !== null}
        onOpenChange={(next) => {
          if (next === false) {
            close();
          }
        }}
        finalFocus={() => (opener.current?.isConnected === true ? opener.current : true)}
      />
    </MetadataDialogContext.Provider>
  );
}
