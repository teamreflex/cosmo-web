import FilterChip from "@/components/collection/filter-chip";
import type { CosmoFilters, SetCosmoFilters } from "@/hooks/use-cosmo-filters";
import { useFilterData } from "@/hooks/use-filter-data";
import { m } from "@/i18n/messages";
import { useDeferredValue } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command";

type Props = {
  collections: CosmoFilters["collectionNo"];
  onChange: SetCosmoFilters;
  /**
   * What the chip reads with nothing picked, in place of "all".
   */
  unsetLabel?: string;
};

export default function CollectionFilter(props: Props) {
  const { collections } = useFilterData();
  const value = props.collections ?? [];

  function handleSelect(collection: string) {
    props.onChange(() => {
      const newFilters = value.includes(collection)
        ? value.filter((f) => f !== collection)
        : [...value, collection];

      return {
        collectionNo: newFilters.length > 0 ? newFilters : null,
      };
    });
  }

  const first = value[0];
  const valueLabel =
    first === undefined
      ? (props.unsetLabel ?? m.filter_value_all())
      : value.length === 1
        ? first
        : m.filter_value_multiple();

  return (
    <FilterChip
      label={m.filter_collections()}
      valueLabel={valueLabel}
      count={value.length}
      active={value.length > 0}
      width={260}
    >
      <Command>
        <CommandInput placeholder={m.common_search_placeholder()} />
        <CollectionOptions collections={collections} selected={value} onSelect={handleSelect} />
      </Command>
    </FilterChip>
  );
}

type CollectionOptionsProps = {
  collections: string[];
  selected: string[];
  onSelect: (collection: string) => void;
};

/**
 * Hundreds of rows, so they render just after the popover has opened. Until then a gap of the
 * list's full height keeps the popover from resizing.
 */
function CollectionOptions({ collections, selected, onSelect }: CollectionOptionsProps) {
  const mounted = useDeferredValue(true, false);
  if (!mounted) return <div className="h-72" />;

  return (
    <CommandList>
      <CommandEmpty>{m.filter_collections_none()}</CommandEmpty>
      <CommandGroup>
        {collections.map((collection) => (
          <CommandItem
            key={collection}
            value={collection}
            data-checked={selected.includes(collection)}
            className="[content-visibility:auto]"
            onSelect={onSelect}
          >
            {collection}
          </CommandItem>
        ))}
      </CommandGroup>
    </CommandList>
  );
}
