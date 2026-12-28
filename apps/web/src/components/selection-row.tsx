import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { ReactNode } from "react";

type Props = {
  collection: Pick<Objekt.Collection, "slug" | "collectionId" | "frontImage" | "frontImageVersion">;
  /** a second line under the collection's name */
  detail?: ReactNode;
  children?: ReactNode;
};

/**
 * One selected collection in a `SelectionBar` popover's list, with its controls as children.
 */
export default function SelectionRow({ collection, detail, children }: Props) {
  return (
    <li className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0">
      <img
        src={getObjektFrontImageUrl(collection, "xs")}
        alt={collection.collectionId}
        className="h-10 w-auto shrink-0 rounded-xs"
        decoding="async"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold">{collection.collectionId}</span>
        {detail}
      </div>
      {children}
    </li>
  );
}
