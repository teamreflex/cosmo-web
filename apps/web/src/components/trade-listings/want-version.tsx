import { m } from "@/i18n/messages";
import { versionLabel } from "@/lib/client/trade-listings";
import { cn } from "@/lib/utils";
import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { IconChevronDown } from "@tabler/icons-react";
import { ObjektReprintTag } from "../objekt/common";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";

// the versions a control offers after Either, in the order it shows them
const versionOptions = ["reprint", "original"] as const;

// the version a control's value stands for, null for Either
const pickedVersion = (picked: string) =>
  versionOptions.find((option) => option === picked) ?? null;

/**
 * The version a chip or a card stands for: the reprint tag, or the tag struck
 * out for a want that takes only originals.
 */
export function VersionTag({
  version,
  className,
  as: Tag = "span",
}: {
  version: ObjektVersion;
  className?: string;
  as?: "span" | "li";
}) {
  if (version === "reprint" && Tag === "span") {
    return <ObjektReprintTag className={cn("shrink-0", className)} />;
  }
  return (
    <Tag title={versionLabel(version)} className={cn("relative shrink-0", className)}>
      <ObjektReprintTag className="w-full" alt={version === "original" ? "" : undefined} />
      {version === "original" && (
        <>
          <span
            aria-hidden
            className="absolute top-1/2 left-1/2 h-0.5 w-[115%] -translate-1/2 -rotate-35 rounded-full bg-red-500 ring-1 ring-black/45"
          />
          <span className="sr-only">{versionLabel(version)}</span>
        </>
      )}
    </Tag>
  );
}

/**
 * The only version a want row takes, in words, or nothing when it takes
 * either.
 */
export function VersionBadge({ version }: { version: ObjektVersion | null }) {
  return version === null ? null : (
    <Badge variant="outline" className="align-middle">
      {versionLabel(version)}
    </Badge>
  );
}

/**
 * Whether a want row takes either version of its objekts or only one.
 */
export function VersionToggle({
  version,
  onChange,
}: {
  version: ObjektVersion | null | undefined;
  onChange: (version: ObjektVersion | null) => void;
}) {
  return (
    <ToggleGroup
      aria-label={m.listing_version()}
      variant="outline"
      size="sm"
      spacing={0}
      value={[version ?? "either"]}
      // pressing the shown version again keeps it
      onValueChange={([picked]) => picked !== undefined && onChange(pickedVersion(picked))}
    >
      <ToggleGroupItem value="either" className="h-7 text-xs">
        {m.listing_version_either()}
      </ToggleGroupItem>
      {versionOptions.map((option) => (
        <ToggleGroupItem key={option} value={option} className="h-7 text-xs">
          {versionLabel(option)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * The same choice for one collection of an "any of" row, as a menu narrow
 * enough to sit under its card.
 */
export function VersionMenu({
  objekt,
  version,
  onChange,
}: {
  /** the collection's name, which tells the row's menus apart */
  objekt: string;
  version: ObjektVersion | null;
  onChange: (version: ObjektVersion | null) => void;
}) {
  const label = version === null ? m.listing_version_either() : versionLabel(version);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-label={`${objekt}: ${label}`}
            className="w-full justify-between gap-1 px-1.5"
          />
        }
      >
        {version === null ? (
          <span className="min-w-0 truncate">{label}</span>
        ) : (
          <VersionTag version={version} className="w-5" />
        )}
        <IconChevronDown className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-fit">
        <DropdownMenuRadioGroup
          value={version ?? "either"}
          onValueChange={(picked) => onChange(pickedVersion(picked))}
        >
          <DropdownMenuRadioItem value="either" closeOnClick>
            {m.listing_version_either()}
          </DropdownMenuRadioItem>
          {versionOptions.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} closeOnClick>
              <span aria-hidden className="flex">
                <VersionTag version={option} className="w-5" />
              </span>
              <span>{versionLabel(option)}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
