import type { MetadataDialogTarget, ObjektMetadataTab } from "@/hooks/use-metadata-dialog";
import { useObjektSerial } from "@/hooks/use-objekt-serial";
import { objektQuery } from "@/lib/queries/objekt-queries";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ObjektGradient, ObjektSidebar } from "../common";
import FlippableObjekt from "../objekt-flippable";
import AttributePanel from "./attribute-panel";
import MetadataFooter from "./metadata-footer";
import MetadataPanel from "./metadata-panel";

type Props = {
  slug: string;
  target?: MetadataDialogTarget;
  isReprint?: boolean;
};

export default function MetadataContent(props: Props) {
  const { data } = useSuspenseQuery(objektQuery(props.slug));
  const { serial } = useObjektSerial();
  // prefer the caller's intent over the URL, since the URL navigation racing
  // with this component's mount can leave `serial` stale on first render
  const [tab, setTab] = useState<ObjektMetadataTab>(() =>
    props.target?.type === "tab"
      ? props.target.tab
      : props.target?.type === "serial" || serial !== undefined
        ? "serials"
        : "metadata",
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-scroll">
        {/* card */}
        <ObjektGradient
          collection={data}
          size={{ width: 600, height: 300 }}
          className="flex shrink-0 items-center justify-center overflow-x-clip border-b border-border p-6"
        >
          <div className="w-full max-w-50 sm:max-w-[min(280px,calc(50dvh*(var(--aspect-photocard))))]">
            <FlippableObjekt collection={data} isReprint={props.isReprint}>
              <ObjektSidebar collection={data} />
            </FlippableObjekt>
          </div>
        </ObjektGradient>

        {/* attributes */}
        <AttributePanel objekt={data} />

        {/* stats + tabs — suspended for metadata query */}
        <MetadataPanel objekt={data} tab={tab} setTab={setTab} />
      </div>

      <MetadataFooter objekt={data} />
    </div>
  );
}
