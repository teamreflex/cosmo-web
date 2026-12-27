import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { m } from "@/i18n/messages";
import type { ObjektProgression } from "@/lib/universal/progress";
import { cn } from "@/lib/utils";
import { hasReprint } from "@apollo/cosmo/reprints";
import { IconSparkles, IconStar } from "@tabler/icons-react";
import { ObjektSidebar } from "../objekt/common";
import ExpandableObjekt from "../objekt/objekt-expandable";

type Props = {
  objekt: ObjektProgression;
};

// no collection gets both badges, because nothing unobtainable is reprinted
const BADGE = "absolute top-1 left-1 rounded-full bg-black p-1 sm:top-2 sm:left-2";

export default function ProgressObjekt({ objekt }: Props) {
  return (
    <ExpandableObjekt
      collection={objekt.collection}
      className={cn(
        "rounded-md md:rounded-lg lg:rounded-lg",
        objekt.obtained === false && "opacity-50",
      )}
    >
      {objekt.collection.unobtainable && (
        <div className={BADGE}>
          <IconStar className="size-4 fill-white text-white" />
        </div>
      )}
      {hasReprint(objekt.collection) && (
        <Tooltip>
          <TooltipTrigger
            render={<span tabIndex={0} />}
            className={BADGE}
            aria-label={m.progress_has_reprint()}
          >
            <IconSparkles className="size-4 text-white" />
          </TooltipTrigger>
          <TooltipContent>{m.progress_has_reprint()}</TooltipContent>
        </Tooltip>
      )}
      <ObjektSidebar collection={objekt.collection} />
    </ExpandableObjekt>
  );
}
