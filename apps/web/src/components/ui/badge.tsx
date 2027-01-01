import { cn } from "@/lib/utils";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";

// a season's own colour, which each variant sets as --season
const seasonTag =
  "season-tag border-current/40 shadow-xs backdrop-blur-sm firefox:backdrop-blur-none";

const badgeVariants = cva(
  "h-5 gap-1 rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:size-3! inline-flex items-center justify-center w-fit whitespace-nowrap shrink-0 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-colors overflow-hidden group/badge",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        secondary: "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive:
          "bg-destructive/10 [a]:hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 text-destructive dark:bg-destructive/20",
        outline: "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        pill: "h-auto rounded-sm border-border bg-transparent px-1.5 py-0.5 text-xxs font-medium tracking-widest text-muted-foreground uppercase [&>svg]:size-2.5!",
        ghost: "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary underline-offset-4 hover:underline",
        // status
        success: "border-success/35 bg-success/10 text-success",
        warning:
          "border-amber-600/35 bg-amber-500/10 text-amber-700 dark:border-amber-400/35 dark:bg-amber-400/10 dark:text-amber-400",
        // misc
        x: "bg-black text-white hover:bg-black/80 dark:bg-white dark:text-black dark:hover:bg-white/90",
        discord: "bg-discord text-white hover:bg-discord/90",
        cosmo: "bg-cosmo text-white hover:bg-cosmo/90",
        staff:
          "h-auto rounded-sm border-orange-500/40 bg-orange-500/10 px-1.5 py-0.5 text-xxs font-medium tracking-widest text-orange-700 uppercase dark:border-orange-400/40 dark:text-orange-300",
        // list types
        "list-have": "border-transparent bg-teal-200 text-teal-800!",
        "list-want": "border-transparent bg-amber-200 text-amber-800!",
        // gravity
        "event-gravity": "border-transparent bg-teal-200 text-teal-700",
        "grand-gravity": "border-transparent bg-pink-300 text-pink-700",
        "gravity-starts": "border-transparent bg-blue-200 text-gravity-starts",
        "gravity-voting": "border-transparent bg-cosmo text-white",
        "gravity-counting": "border-transparent bg-amber-200 text-gravity-counting",
        // spin outcomes
        "spin-success": "border-transparent bg-sky-200 text-sky-800",
        "spin-special": "border-transparent text-neutral-800",
        "spin-premier": "border-transparent bg-amber-200 text-amber-900",
        "spin-fail":
          "border-dashed border-orange-500/70 bg-transparent text-orange-700 dark:border-orange-400/70 dark:text-orange-300",
        "spin-pending": "border-cosmo/40 bg-cosmo/15 text-foreground",
        // event system
        "event-era":
          "shadow-xs border-foreground/30 text-foreground backdrop-blur-sm transform-gpu bg-foreground/10 firefox:backdrop-blur-none",
        // objekt seasons
        "season-atom": `${seasonTag} [--season:var(--color-atom)]`,
        "season-binary": `${seasonTag} [--season:var(--color-binary)]`,
        "season-cream": `${seasonTag} [--season:var(--color-cream)]`,
        "season-divine": `${seasonTag} [--season:var(--color-divine)]`,
        "season-ever": `${seasonTag} [--season:var(--color-ever)]`,
        "season-summer": `${seasonTag} [--season:var(--color-summer)]`,
        "season-autumn": `${seasonTag} [--season:var(--color-autumn)]`,
        "season-winter": `${seasonTag} [--season:var(--color-winter)]`,
        "season-spring": `${seasonTag} [--season:var(--color-spring)]`,
        "season-cool": `${seasonTag} [--season:var(--color-cool)]`,
        "season-warm": `${seasonTag} [--season:var(--color-warm)]`,
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

export { Badge };
