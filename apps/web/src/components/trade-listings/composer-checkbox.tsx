import { type ReactNode, useId } from "react";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldLabel } from "../ui/field";

type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** what ticking it means, its label */
  children: ReactNode;
};

/**
 * One of the listing's own settings, ticked on or off beside the terms it
 * belongs to.
 */
export default function ComposerCheckbox({
  checked,
  onChange,
  children,
}: Props) {
  const id = useId();
  return (
    <Field orientation="horizontal" className="w-auto gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id} className="min-h-9 font-normal max-sm:min-h-11">
        {children}
      </FieldLabel>
    </Field>
  );
}
