import { describe, expect, it } from "bun:test";
import {
  type ArtistValueToggle,
  singleArtistChip,
} from "../src/components/collection/artist-value-toggle";
import { type CosmoFilters, defaultFilters } from "../src/hooks/use-cosmo-filters";
import { resolveUpdate } from "../src/lib/client/filters";

/**
 * What a season chip's toggle changes in the filters.
 */
function toggle(filters: Partial<CosmoFilters>, change: ArtistValueToggle, scoped = false) {
  const prev = { ...defaultFilters, ...filters };
  let changed: Partial<CosmoFilters> = {};
  singleArtistChip(
    "season",
    prev.artist,
    (update) => {
      changed = resolveUpdate(update, prev);
    },
    { scoped },
  ).onToggle(change);
  return changed;
}

describe("singleArtistChip", () => {
  it("unticks one value and keeps the rest while no artist is set", () => {
    expect(
      toggle(
        { season: ["Atom01", "Binary01"], member: ["SeoYeon"] },
        { artist: "tripleS", value: "Atom01", values: ["Binary01"] },
      ),
    ).toEqual({ artist: "tripleS", season: ["Binary01"] });
  });

  it("switches to another artist with only the picked value", () => {
    expect(
      toggle(
        { artist: "tripleS", season: ["Atom01"] },
        { artist: "artms", value: "Binary01", values: ["Atom01", "Binary01"] },
      ),
    ).toEqual({ artist: "artms", season: ["Binary01"] });
  });

  it("sets the artist with the first value beside an Artist chip", () => {
    expect(toggle({}, { artist: "tripleS", value: "Atom01", values: ["Atom01"] }, true)).toEqual({
      artist: "tripleS",
      season: ["Atom01"],
    });
  });
});
