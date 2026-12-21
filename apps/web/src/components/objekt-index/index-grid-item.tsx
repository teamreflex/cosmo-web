import { collectionKey } from "@/hooks/use-objekt-selection";
import { Objekt } from "@/lib/universal/objekt-conversion";
import type { IndexedCollection } from "@/lib/universal/objekts";
import type { ObjektList } from "@apollo/database/web/types";
import { memo, useMemo } from "react";
import { ObjektSidebar } from "../objekt/common";
import ExpandableObjekt from "../objekt/objekt-expandable";
import { ShareOverlay, TopOverlay } from "./index-overlay";

type Props = {
  item: IndexedCollection;
  id: string;
  priority: boolean;
  authenticated: boolean;
  objektLists: ObjektList[];
  setActiveObjekt: (slug: string | undefined) => void;
};

export const IndexGridItem = memo(function IndexGridItem({
  item,
  priority,
  authenticated,
  objektLists,
  setActiveObjekt,
}: Props) {
  const collection = useMemo(() => Objekt.fromIndexer(item), [item]);

  return (
    <ExpandableObjekt
      collection={collection}
      selectionKey={collectionKey(collection.slug)}
      setActive={setActiveObjekt}
      priority={priority}
    >
      <ObjektSidebar collection={collection} />
      {authenticated ? (
        <TopOverlay collection={collection} objektLists={objektLists} />
      ) : (
        <ShareOverlay collection={collection} />
      )}
    </ExpandableObjekt>
  );
});
