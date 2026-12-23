import type { ComposerForm } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { MAX_POOL } from "@apollo/trades/caps";
import { IconArrowLeft } from "@tabler/icons-react";
import { useWatch } from "react-hook-form";
import { Button } from "../ui/button";
import TradePicker from "./trade-picker";

/**
 * The offered objekts' picker, in place of the form while it's open.
 */
export default function ComposerPicker({
  form,
  address,
  editedListing,
  onToggle,
  onBack,
}: {
  form: ComposerForm;
  address: string;
  editedListing: string | undefined;
  onToggle: (objekt: Objekt.Objekt) => void;
  onBack: () => void;
}) {
  const offered = useWatch({ control: form.control, name: "offered" });

  return (
    <TradePicker
      address={address}
      heading={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onBack}>
            <IconArrowLeft />
            {m.common_back()}
          </Button>
          <span className="text-sm font-semibold">{m.listing_composer_add_objekts()}</span>
        </>
      }
      picked={new Set(offered.map((item) => item.tokenId))}
      full={offered.length >= MAX_POOL}
      editedListing={editedListing}
      pickedLabel={m.listing_composer_pill_offering()}
      onToggle={onToggle}
      onDone={onBack}
    />
  );
}
