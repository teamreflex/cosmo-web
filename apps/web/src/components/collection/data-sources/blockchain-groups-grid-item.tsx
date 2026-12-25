import type { Objekt } from "@/lib/universal/objekt-conversion";
import { memo } from "react";
import GroupedObjekt from "../../objekt/objekt-collection-group";

type Props = {
  item: Objekt.Group;
  id: string;
  priority: boolean;
  gridColumns: number;
};

export const BlockchainGroupsGridItem = memo(function BlockchainGroupsGridItem({
  item,
  priority,
  gridColumns,
}: Props) {
  return <GroupedObjekt group={item} gridColumns={gridColumns} priority={priority} />;
});
