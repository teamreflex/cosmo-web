import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { m } from "@/i18n/messages";
import { ChatClient } from "@/lib/client/chat";
import { useAtomSet } from "@effect/atom-react";
import { Exit } from "effect";
import { type Ref, useId, useImperativeHandle } from "react";

// removes the message, or finds it already removed; false when chat refuses or can't be reached
export type RemoveMessage = () => Promise<boolean>;

type Props = {
  ref: Ref<RemoveMessage>;
  messageId: number;
  reportId: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/**
 * The Ban dialog's option to remove the reported message with the ban.
 * Only chat can remove it, so the dialog calls `ref` before it bans.
 * Loaded only with a message report, since it brings chat's client.
 */
export default function RemoveMessageField({
  ref,
  messageId,
  reportId,
  checked,
  onCheckedChange,
}: Props) {
  const id = useId();
  const remove = useAtomSet(ChatClient.mutation("Remove"), { mode: "promiseExit" });
  useImperativeHandle(
    ref,
    () => async () => Exit.isSuccess(await remove({ payload: { messageId, reportId } })),
  );

  return (
    <Field orientation="horizontal" className="gap-2.5">
      <Checkbox id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <FieldContent>
        <FieldLabel htmlFor={id}>{m.admin_ban_remove_message()}</FieldLabel>
        <FieldDescription>{m.admin_ban_remove_message_hint()}</FieldDescription>
      </FieldContent>
    </Field>
  );
}
