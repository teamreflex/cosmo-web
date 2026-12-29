import { cn } from "@/lib/utils";
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { IconCheck } from "@tabler/icons-react";

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative flex size-4 shrink-0 items-center justify-center rounded-sm border border-border shadow-xs transition-colors outline-none group-has-disabled/field:opacity-50 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-cosmo/60 aria-invalid:border-destructive aria-invalid:aria-checked:border-primary data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground dark:data-checked:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        <IconCheck />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

/**
 * A checkbox's looks alone, for a row or tile that is itself the button.
 */
function CheckboxMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      data-checked={checked || undefined}
      className="flex size-4 shrink-0 items-center justify-center rounded-sm border border-border transition-colors data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
    >
      {checked && <IconCheck className="size-3.5" />}
    </span>
  );
}

export { Checkbox, CheckboxMark };
