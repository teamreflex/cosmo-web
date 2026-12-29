import type { CosmoFilters, SetCosmoFilters } from "@/hooks/use-cosmo-filters";
import { m } from "@/i18n/messages";
import { versionLabel } from "@/lib/client/trade-listings";
import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { VersionTag } from "../trade-listings/want-version";
import FilterChip from "./filter-chip";
import SingleSelectList, { type SingleSelectOption } from "./single-select-list";

type VersionValue = "any" | ObjektVersion;

type Props = {
  version: CosmoFilters["version"];
  onChange: SetCosmoFilters;
};

export default function VersionFilter({ version, onChange }: Props) {
  const options: SingleSelectOption<VersionValue>[] = [
    {
      value: "any",
      label: m.filter_version_any(),
      sublabel: m.filter_version_any_sub(),
    },
    versionOption("reprint"),
    versionOption("original"),
  ];

  return (
    <FilterChip
      label={m.listing_version()}
      valueLabel={version ? versionLabel(version) : m.filter_value_all()}
      active={Boolean(version)}
      width={240}
    >
      {({ close }) => (
        <SingleSelectList
          options={options}
          value={version ?? "any"}
          onChange={(value) => onChange({ version: value === "any" ? undefined : value })}
          close={close}
        />
      )}
    </FilterChip>
  );
}

function versionOption(version: ObjektVersion): SingleSelectOption<VersionValue> {
  return {
    value: version,
    label: versionLabel(version),
    icon: (
      <span aria-hidden className="flex">
        <VersionTag version={version} className="w-5" />
      </span>
    ),
  };
}
