import ArtistIcon from "@/components/artist-icon";
import { useArtists } from "@/hooks/use-artists";
import { formatCount } from "@/lib/client/number";
import { fetchComoDropsQuery } from "@/lib/queries/como";
import { useSuspenseQuery } from "@tanstack/react-query";

type Props = {
  address: string;
};

export default function ComoTotals({ address }: Props) {
  const { data } = useSuspenseQuery(fetchComoDropsQuery(address));
  const { artistList } = useArtists();

  return (
    <div className="flex items-center gap-3">
      {artistList.map((artist) => (
        <div className="flex items-center gap-1" key={artist.name}>
          <ArtistIcon artist={artist.id} />
          <span className="font-semibold tabular-nums">
            +
            {formatCount(
              data
                .filter((drop) => drop.artistId === artist.id.toLowerCase())
                .reduce((sum, drop) => sum + drop.amount, 0),
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
