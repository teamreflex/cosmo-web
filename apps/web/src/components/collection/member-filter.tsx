import { useArtists } from "@/hooks/use-artists";
import { m } from "@/i18n/messages";
import { isFormerMember } from "@/lib/universal/former-members";
import { artistColors, cn } from "@/lib/utils";
import type { CosmoArtistWithMembersBFF, CosmoMemberBFF } from "@apollo/cosmo/types/artists";
import type { ValidArtist } from "@apollo/cosmo/types/common";
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { IconDots } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

const PANEL_CLASS =
  "member-filter-scrollbar flex w-fit max-w-[95vw] flex-row items-center justify-items-start gap-2 overflow-x-auto rounded-lg border-transparent bg-(--artist-color/0.15) px-2 py-1 backdrop-blur-[30px] backdrop-brightness-[1.3] backdrop-saturate-160";

type Props = {
  showArtists?: boolean;
  align?: "center" | "end";
  activeArtist?: string | null;
  activeMembers: string[];
  multiple?: boolean;
  updateArtist: (artist: ValidArtist) => void;
  updateMember: (member: string) => void;
};

export default function MemberFilter({
  showArtists = true,
  align = "center",
  activeArtist,
  activeMembers,
  multiple = false,
  updateArtist,
  updateMember,
}: Props) {
  const { selected } = useArtists();
  const [openArtistId, setOpenArtistId] = useState<string | null>(null);
  const [lastOpenArtistId, setLastOpenArtistId] = useState<string | null>(null);
  const [lastCloseTime, setLastCloseTime] = useState<number>(0);
  const anchorRef = useRef<HTMLDivElement>(null);

  // keep track of the last opened artist for exit animation
  const displayArtistId = openArtistId ?? lastOpenArtistId;
  const displayArtist = selected.find((a) => a.id === displayArtistId);

  function handleOpenChange(open: boolean, details: PopoverPrimitive.Root.ChangeEventDetails) {
    if (open) return;
    /**
     * A press on the open artist's own logo toggles it closed in handleOpen,
     * so letting it close here as well would flicker it back open.
     */
    if (
      details.reason === "outside-press" &&
      details.event.target instanceof Element &&
      details.event.target.closest("[data-artist-trigger]")?.getAttribute("data-artist-id") ===
        openArtistId
    ) {
      details.cancel();
      return;
    }
    setOpenArtistId(null);
    setLastCloseTime(Date.now());
  }

  function handleOpen(artistId: string) {
    const now = Date.now();
    const timeSinceClose = now - lastCloseTime;

    // if clicking the currently open artist, manually close it
    if (openArtistId === artistId) {
      setOpenArtistId(null);
      setLastCloseTime(now);
      return;
    }

    // if we just closed (within 300ms) and clicking the same artist that was open,
    // this is part of the close event, ignore it
    if (openArtistId === null && lastOpenArtistId === artistId && timeSinceClose < 300) {
      return;
    }

    // if switching to a different artist, let the popover close first, then open new one
    if (openArtistId !== null && openArtistId !== artistId) {
      setOpenArtistId(null);
      setLastCloseTime(now);
      // open the new artist after a brief delay to allow close animation
      setTimeout(() => {
        setOpenArtistId(artistId);
        setLastOpenArtistId(artistId);
      }, 10);
      return;
    }

    // otherwise, open the popover immediately
    setOpenArtistId(artistId);
    setLastOpenArtistId(artistId);
  }

  return (
    <Popover open={openArtistId !== null} onOpenChange={handleOpenChange}>
      <div className="relative flex h-fit w-full items-center justify-center gap-2 py-1">
        <div
          ref={anchorRef}
          className={cn(
            "pointer-events-none absolute top-[44px] h-px w-px",
            align === "center" ? "left-1/2 -translate-x-1/2" : "right-0",
          )}
        />

        {selected.map((artist) => (
          <ArtistTriggerButton
            key={artist.id}
            artist={artist}
            activeArtist={activeArtist ?? null}
            activeMembers={activeMembers}
            isOpen={openArtistId === artist.id}
            onOpen={handleOpen}
          />
        ))}
      </div>

      {displayArtist && (
        <ArtistPopoverContent
          anchor={anchorRef}
          artist={displayArtist}
          align={align}
          activeArtist={activeArtist ?? null}
          activeMembers={activeMembers}
          multiple={multiple}
          showArtists={showArtists}
          onArtistSelect={updateArtist}
          onMemberSelect={updateMember}
          onClose={() => setOpenArtistId(null)}
        />
      )}
    </Popover>
  );
}

type ArtistTriggerButtonProps = {
  artist: CosmoArtistWithMembersBFF;
  activeArtist: string | null;
  activeMembers: string[];
  isOpen: boolean;
  onOpen: (artistId: string) => void;
};

function ArtistTriggerButton(props: ArtistTriggerButtonProps) {
  const isArtistActive = props.activeArtist === props.artist.id;
  const isMemberActive = props.artist.artistMembers.some((member) =>
    props.activeMembers.includes(member.name),
  );
  const isActive = props.isOpen || isArtistActive || isMemberActive;
  const artistColor = artistColors[props.artist.id];

  function handlePointerDown(e: React.PointerEvent) {
    // prevent this from being detected as clicking outside
    e.preventDefault();
    props.onOpen(props.artist.id);
  }

  return (
    <MemberFilterButton
      name={props.artist.title}
      isActive={isActive}
      color={artistColor}
      onPointerDown={handlePointerDown}
      data-artist-trigger="true"
      data-artist-id={props.artist.id}
    >
      <MemberImage name={props.artist.title} image={props.artist.logoImageUrl} />
    </MemberFilterButton>
  );
}

type ArtistPopoverContentProps = {
  anchor: React.RefObject<HTMLDivElement | null>;
  artist: CosmoArtistWithMembersBFF;
  align: "center" | "end";
  activeArtist: string | null;
  activeMembers: string[];
  multiple: boolean;
  showArtists?: boolean;
  onArtistSelect: (artist: ValidArtist) => void;
  onMemberSelect: (member: string) => void;
  onClose: () => void;
};

function ArtistPopoverContent(props: ArtistPopoverContentProps) {
  const isArtistActive = props.activeArtist === props.artist.id;
  const artistColor = artistColors[props.artist.id];
  const formerMembers = props.artist.artistMembers.filter(isFormerMember);

  function handleArtistSelect() {
    props.onArtistSelect(props.artist.id);
    props.onClose();
  }

  function handleMemberSelect(member: string) {
    props.onMemberSelect(member);
    // keep the popover open in multi-select mode so several members can be picked
    if (!props.multiple) {
      props.onClose();
    }
  }

  return (
    <PopoverContent
      style={{
        "--artist-color": artistColor,
      }}
      anchor={props.anchor}
      align={props.align}
      side="bottom"
      positionerClassName="z-20"
      className={cn(PANEL_CLASS, "xl:justify-center")}
    >
      {props.showArtists === true && (
        <MemberFilterButton
          name={props.artist.title}
          isActive={isArtistActive}
          color={artistColor}
          onClick={handleArtistSelect}
          useLabel
        >
          <MemberImage name={props.artist.title} image={props.artist.logoImageUrl} />
        </MemberFilterButton>
      )}

      <MemberButtons
        members={props.artist.artistMembers.filter((member) => !isFormerMember(member))}
        activeMembers={props.activeMembers}
        onSelect={handleMemberSelect}
      />

      {formerMembers.length > 0 && (
        <FormerMembersMenu
          members={formerMembers}
          activeMembers={props.activeMembers}
          artistColor={artistColor}
          onSelect={handleMemberSelect}
        />
      )}
    </PopoverContent>
  );
}

type MemberButtonsProps = {
  members: CosmoMemberBFF[];
  activeMembers: string[];
  onSelect: (member: string) => void;
};

function MemberButtons(props: MemberButtonsProps) {
  return props.members.map((member) => (
    <MemberFilterButton
      key={member.name}
      name={member.name}
      isActive={props.activeMembers.includes(member.name)}
      color={member.primaryColorHex}
      onClick={() => props.onSelect(member.name)}
      useLabel
    >
      <MemberImage name={member.name} image={member.profileImageUrl} />
    </MemberFilterButton>
  ));
}

type FormerMembersMenuProps = MemberButtonsProps & {
  artistColor: string;
};

/**
 * Members COSMO doesn't list, kept apart because it replaces the photos of current members only.
 * The button takes the color of the one picked, which the closed menu hides.
 */
function FormerMembersMenu({ artistColor, ...props }: FormerMembersMenuProps) {
  const active = props.members.find((member) => props.activeMembers.includes(member.name));

  return (
    <Popover>
      <PopoverTrigger
        aria-label={m.member_filter_more()}
        render={
          <MemberFilterButton
            name={m.member_filter_more()}
            isActive={active !== undefined}
            color={active?.primaryColorHex}
            useLabel
          />
        }
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-muted">
          <IconDots className="size-5" />
        </span>
      </PopoverTrigger>
      <PopoverContent
        style={{
          "--artist-color": artistColor,
        }}
        align="end"
        // clears the button's label and the edge of the row it sits in
        sideOffset={26}
        positionerClassName="z-20"
        className={PANEL_CLASS}
      >
        <MemberButtons {...props} />
      </PopoverContent>
    </Popover>
  );
}

type MemberFilterButtonProps = React.ComponentPropsWithRef<"button"> & {
  name: string;
  isActive: boolean;
  color?: string;
  useLabel?: boolean;
};

function MemberFilterButton({
  name,
  isActive,
  color,
  ref,
  style,
  className,
  useLabel = false,
  ...props
}: MemberFilterButtonProps) {
  return (
    <div className="flex flex-col items-center">
      <button
        {...props}
        ref={ref}
        style={{
          ...style,
          "--member-color": color ?? "var(--color-cosmo)",
        }}
        className={cn(
          "rounded-full ring-3 ring-transparent drop-shadow-sm transition-shadow focus:outline-none",
          isActive && "ring-(--member-color)",
          className,
        )}
      />
      {useLabel && (
        <span className="text-xs text-foreground dark:[text-shadow:0_0_10px_rgb(0_0_0/60%),0_0_2px_rgb(0_0_0/80%),0_1px_2px_rgb(0_0_0/100%)]">
          {name}
        </span>
      )}
    </div>
  );
}

type MemberImageProps = {
  name: string;
  image: string;
};

function MemberImage(props: MemberImageProps) {
  return (
    <div className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-muted">
      <span>{props.name.charAt(0)}</span>
      <img
        className="absolute size-10 rounded-full text-[0px]"
        src={props.image}
        alt={props.name}
      />
    </div>
  );
}
