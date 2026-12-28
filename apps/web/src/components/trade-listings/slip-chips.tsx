import { useArtists } from "@/hooks/use-artists";
import { m } from "@/i18n/messages";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import {
  askingPriceText,
  chipObjektName,
  collectionNumber,
  formatAmount,
  onOfflineLabel,
} from "@/lib/client/trade-listings";
import type { SlipChip } from "@/lib/universal/listing-slip";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { getSeasonColor } from "@/lib/universal/seasons";
import { artistColors, cn } from "@/lib/utils";
import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { toUiArtist } from "@apollo/cosmo/types/common";
import type { ListingPayment } from "@apollo/trades/payment";
import type { ObjektAttributes } from "@apollo/trades/range";
import { formatSerial } from "@apollo/util";
import { IconCash } from "@tabler/icons-react";
import type { CSSProperties, ReactNode } from "react";
import { VersionTag } from "./want-version";

/**
 * A chip's size: `sm` on a slip's lines, `md` on the listing page.
 */
const sizes = {
  sm: { chip: "h-6 px-2.25", image: "size-4", withImage: "pl-0.75" },
  md: { chip: "h-7 px-2.5", image: "size-5", withImage: "pl-1" },
};

type ChipSize = keyof typeof sizes;

/**
 * One value of a want or an offer as a rounded chip, an artist's logo or a
 * member's picture at its start, or another `lead` such as season dots. A
 * chip wider than its line truncates its text.
 */
export function Chip({
  size = "md",
  image,
  lead,
  style,
  className,
  children,
}: {
  size?: ChipSize;
  image?: string;
  lead?: ReactNode;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      dir="auto"
      style={style}
      className={cn(
        "inline-flex max-w-full min-w-0 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card text-xs font-medium whitespace-nowrap",
        sizes[size].chip,
        image !== undefined && sizes[size].withImage,
        className,
      )}
    >
      {image !== undefined && (
        <img src={image} alt="" className={cn("shrink-0 rounded-full", sizes[size].image)} />
      )}
      {lead}
      <span className="min-w-0 truncate">{children}</span>
    </li>
  );
}

/**
 * A slip line's chip, as listing-slip describes each kind.
 */
export function SlipChipItem({
  chip,
  card = false,
}: {
  chip: SlipChip;
  /** a collection reads as its card instead */
  card?: boolean;
}) {
  switch (chip.kind) {
    case "collection":
      return card ? (
        <CollectionCard
          attributes={chip.attributes}
          collection={chip.collection}
          serial={chip.serial}
          version={chip.version}
        />
      ) : (
        <CollectionChip
          attributes={chip.attributes}
          collection={chip.collection}
          serial={chip.serial}
          version={chip.version}
          copies={chip.copies}
        />
      );
    case "artist":
      return <ArtistChip size="sm" artist={chip.artist} />;
    case "member":
      return <MemberChip size="sm" member={chip.member} />;
    case "seasons":
      return <SeasonsChip size="sm" seasons={chip.seasons} />;
    case "value":
      return (
        <Chip size="sm" className={cn(chip.column === "collectionNo" && "font-mono")}>
          {chip.column === "onOffline" ? onOfflineLabel(chip.value) : chip.value}
        </Chip>
      );
    case "values":
      return (
        <Chip size="sm">
          {chip.column === "class"
            ? m.listing_chip_classes({ count: chip.count })
            : m.listing_chip_numbers({ count: chip.count })}
        </Chip>
      );
    case "version":
      return <VersionTag version={chip.version} className="w-6 self-center" as="li" />;
    case "payment":
      return <PaymentChip payment={chip.payment} perUnit={chip.perUnit} />;
    case "more":
      return (
        <Chip size="sm" className="font-mono text-muted-foreground">
          {m.listing_chip_more({ count: chip.count })}
        </Chip>
      );
    case "lines":
      return (
        <Chip size="sm" className="border-dashed text-muted-foreground">
          {m.listing_chip_more_lines({ count: chip.count })}
        </Chip>
      );
  }
}

/**
 * A collection in an expanded row's grid: its card, named in full on
 * hover, over a token's serial or else the collection's number.
 */
function CollectionCard({
  attributes,
  collection,
  serial,
  version,
}: {
  attributes: ObjektAttributes;
  collection: Objekt.Collection | null;
  serial: number | null;
  version: ObjektVersion | null;
}) {
  const name = chipObjektName(collection, attributes);
  return (
    <li
      title={serial === null ? name : `${name} ${formatSerial(serial)}`}
      className="relative flex w-11 flex-col items-center gap-1.5"
    >
      {collection === null ? (
        <span className="h-17 w-11 rounded-[3px] bg-muted" />
      ) : (
        <img
          src={getObjektFrontImageUrl(collection, "xs")}
          alt={name}
          width={44}
          height={68}
          loading="lazy"
          decoding="async"
          className="h-17 w-11 rounded-[3px] bg-muted object-cover object-top"
        />
      )}
      {version !== null && (
        <VersionTag version={version} className="absolute top-0.5 left-0.5 w-5" />
      )}
      <span className="font-mono text-xxs leading-none text-muted-foreground tabular-nums">
        {serial === null ? collectionNumber(collection, attributes) : formatSerial(serial)}
      </span>
    </li>
  );
}

/**
 * A collection as its member's chip, "HeeJin Atom02 201Z", in the member's
 * colour, with a lone token's serial or how many copies a side holds.
 */
function CollectionChip({
  attributes,
  collection,
  serial,
  version,
  copies,
}: {
  attributes: ObjektAttributes;
  collection: Objekt.Collection | null;
  serial: number | null;
  version: ObjektVersion | null;
  copies: number;
}) {
  const { getMember } = useArtists();
  const member = getMember(attributes.member);
  return (
    <Chip
      size="sm"
      image={member?.profileImageUrl}
      style={member === undefined ? undefined : { "--tint": member.primaryColorHex }}
      // a long name gives way on a line kept from wrapping, down to its picture and a letter or two
      className={cn("min-w-10 shrink", member !== undefined && memberTint)}
    >
      {/* first, because a long name is cut short */}
      {version !== null && (
        <VersionTag version={version} className="me-1 inline-block w-5 align-middle" />
      )}
      {chipObjektName(collection, attributes)}
      {serial !== null && (
        <span className="ms-1.5 font-mono text-muted-foreground tabular-nums">
          {formatSerial(serial)}
        </span>
      )}
      {copies > 1 && (
        <span className="ms-1.5 font-mono text-muted-foreground tabular-nums">×{copies}</span>
      )}
    </Chip>
  );
}

// a member's chip: bordered and washed in their colour, set as --tint
const memberTint = "border-(--tint)/60 bg-[color-mix(in_oklab,var(--tint)_14%,var(--color-card))]";

/**
 * A group as its logo and name, bordered in its colour.
 */
export function ArtistChip({ size, artist }: { size: ChipSize; artist: string }) {
  const { getArtist } = useArtists();
  const valid = toUiArtist(artist);
  const group = valid === undefined ? undefined : getArtist(valid);
  if (valid === undefined || group === undefined) {
    return <Chip size={size}>{artist}</Chip>;
  }
  return (
    <Chip
      size={size}
      image={group.logoImageUrl}
      style={{ "--tint": artistColors[valid] }}
      className="border-(--tint)/60"
    >
      {group.title}
    </Chip>
  );
}

/**
 * A member as their picture and name, in their colour.
 */
export function MemberChip({ size, member }: { size: ChipSize; member: string }) {
  const { getMember } = useArtists();
  const found = getMember(member);
  return found === undefined ? (
    <Chip size={size}>{member}</Chip>
  ) : (
    <Chip
      size={size}
      image={found.profileImageUrl}
      style={{ "--tint": found.primaryColorHex }}
      className={memberTint}
    >
      {found.name}
    </Chip>
  );
}

/**
 * Seasons as their colours' dots, overlapping, and the season's name, or
 * how many there are.
 */
export function SeasonsChip({ size, seasons }: { size: ChipSize; seasons: readonly string[] }) {
  const [only] = seasons;
  return (
    <Chip
      size={size}
      lead={
        <span aria-hidden className="flex shrink-0">
          {seasons.map((season) => (
            <span
              key={season}
              style={{
                backgroundColor: getSeasonColor(season) ?? "var(--color-muted)",
              }}
              className="size-2 shrink-0 rounded-full ring-[1.5px] ring-card not-first:-ml-0.5"
            />
          ))}
        </span>
      }
    >
      {only !== undefined && seasons.length === 1
        ? only
        : m.listing_chip_seasons({ count: seasons.length })}
    </Chip>
  );
}

/**
 * A payment as its price, "$3.00", or a buy listing's price for each unit,
 * "$3.00 each", with whether it takes offers.
 */
function PaymentChip({ payment, perUnit }: { payment: ListingPayment; perUnit: boolean }) {
  return (
    <Chip
      size="sm"
      lead={<IconCash aria-hidden className="size-3.5 shrink-0 text-emerald-500" />}
      className="pl-1.5"
    >
      {perUnit && payment.amount !== null
        ? perUnitPriceText({ ...payment, amount: payment.amount })
        : askingPriceText(payment)}
    </Chip>
  );
}

// "$3.00 each", and that it takes offers
function perUnitPriceText(payment: ListingPayment & { amount: number }) {
  const price = m.listing_payment_per_unit({
    amount: formatAmount(payment.amount, payment.currency),
  });
  return payment.mode === "price_or_offer"
    ? `${price} · ${m.listing_payment_open_to_offers_tag()}`
    : price;
}
