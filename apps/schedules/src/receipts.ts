import { addr, Addresses } from "@apollo/util";
import { Schema } from "effect";

/**
 * The logs of a transaction receipt, in order. `topics` holds a log's event hash, then the
 * event's indexed fields.
 */
export const Receipt = Schema.Struct({
  logs: Schema.Array(
    Schema.Struct({
      address: Schema.String,
      topics: Schema.Array(Schema.String),
      data: Schema.String,
    }),
  ),
});

// Transfer(address indexed from, address indexed to, uint256 indexed tokenId)
const OBJEKT_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

// TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)
const COMO_TRANSFER = "0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62";

// an address is the last 20 bytes of its 32-byte word
const wordToAddress = (word: string) => addr(`0x${word.slice(-40)}`);

/**
 * The COMO paid out with each objekt a transaction minted, by token id.
 *
 * An objekt's COMO is minted to its recipient after its own Transfer log and before the next
 * objekt's. The same amount is then minted to MODHAUS' community pool, which isn't counted.
 * The contract function called says nothing, because one call mints spin rewards and purchases
 * together.
 */
export function mintComo({ logs }: typeof Receipt.Type) {
  const como = new Map<string, number>();
  let unpaid: { tokenId: string; to: string } | undefined;

  for (const { address, topics, data } of logs) {
    const contract = addr(address);
    const [event, first = "", second = "", third = ""] = topics;

    if (contract === Addresses.OBJEKT && event === OBJEKT_TRANSFER) {
      unpaid = undefined;
      if (wordToAddress(first) === Addresses.NULL) {
        unpaid = { tokenId: BigInt(third).toString(), to: wordToAddress(second) };
        como.set(unpaid.tokenId, 0);
      }
    } else if (
      unpaid !== undefined &&
      contract === Addresses.COMO &&
      event === COMO_TRANSFER &&
      wordToAddress(second) === Addresses.NULL &&
      wordToAddress(third) === unpaid.to
    ) {
      // data is the COMO token id's word, then the amount's
      como.set(unpaid.tokenId, Number(`0x${data.slice(-64)}`));
      unpaid = undefined;
    }
  }

  return como;
}
