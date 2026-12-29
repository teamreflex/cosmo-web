# Design: surfaces, spacing and edges

What a box looks like and how much room it gets, in `apps/web`. Fonts, sizes and tracking are in [frontend.md](frontend.md#tailwind).

The model is a desk: a panel is a tray, an inset is a compartment in the tray, a slot is an empty card sleeve, and a control is something you press. A person should know which one they are looking at before reading a word, so each looks one way everywhere.

## Picking a surface

The surfaces are utilities in `styles/surfaces.css`. Put one on whatever element fits, and add layout and padding beside it.

| The box is…                                              | Use                               | Padding                                 |
| -------------------------------------------------------- | --------------------------------- | --------------------------------------- |
| On the page: a section, a list, a table, a stat          | `panel`, or `Card` with its parts | `p-4`; rows and headers `px-4 py-3`     |
| On the page, and full width on phones (staff lists)      | `panel-bleed`                     | the same                                |
| Inside a panel, dialog or sheet                          | `panel-inset`                     | `p-3`; short ones `px-3 py-2.5`         |
| Empty, or where something gets added                     | `panel-slot`, or `Empty` with it  | `Empty`'s own, or the box it stands for |
| One answer among several, with its own radio or checkbox | `panel-choice` on the `<label>`   | `px-3 py-2.5`                           |
| A message about the state of the page                    | `Alert`                           | its own                                 |

- Never hand-write `rounded-* border bg-card`. A surface that needs another colour overrides it beside the utility (`panel border-destructive/30`), because Tailwind sorts single-property utilities after these.
- A panel never sits in a panel. The inner box is an inset, and one inside an inset is a heading and space.
- A panel showing one headline figure (`components/progress/progress-member.tsx`) grows to `md:p-6`.

## Corners

Corners get rounder as boxes get bigger, so a nested corner always sits inside the one around it.

| Radius              | For                                                    |
| ------------------- | ------------------------------------------------------ |
| `rounded-xs`        | Objekt thumbnails and colour swatches                  |
| `rounded-sm`        | Anything pressed or typed in, menu items, small images |
| `rounded-md`        | Insets, choices, menus, popovers, tooltips             |
| `rounded-lg`        | Panels, slots, dialogs, drawers                        |
| `rounded-full`      | Avatars, badges, chips                                 |
| `rounded-photocard` | A drawn objekt card, which scales with it              |

## Edges

- A box's edge is `border`, never `ring`. A ring is drawn outside the box, so the box sticks out 1px past the column it should line up with.
- A small logo or avatar takes a `ring` instead, because a border would shrink the picture.
- Every resting line is `border-border`: a panel's edge, the rule under its header and the lines between its rows.
- Dashed means empty or missing, such as an add button, an unfilled place or an objekt that's gone. The one other dashed line is the tear between the two halves of a trade slip (`components/trade-listings/slip.tsx`).
- A clickable surface answers the pointer with `hover:border-foreground/20`.
- Picked is violet: `border-cosmo/60 bg-cosmo/10`. `panel-choice` does this for the radio or checkbox inside it.
- Teal is the side being offered, amber the side being asked for or a warning, `success` green is done or valid, and `destructive` red is a failure or something that can't be undone. A tinted edge always means one of these.
- A season's name is a `season-*` `Badge`, whose shades come from the `season-tag` utility so that they stay readable in both themes. Don't set a season's raw colour as text.
- `CheckboxMark` draws a checkbox for a row that is itself the button. Don't draw another.

## Spacing

One gutter per kind of container, so a header, its body and its footer share a left edge.

| Container               | Gutter       | Where it comes from                         |
| ----------------------- | ------------ | ------------------------------------------- |
| Page                    | 16px         | `container`                                 |
| Panel, sheet, drawer    | 16px, `px-4` | `Card`, `SheetHeader`, `DrawerHeader`       |
| Dialog and alert dialog | 24px, `p-6`  | `DialogContent`                             |
| `ResponsiveSheet`       | 16px, `px-4` | its header and footer; the body pads itself |
| Popover, inset          | 12px, `px-3` | `PopoverContent`                            |

- `page` beside `container` sets the space above and below a page's content (16px and 40px). A page whose content sits right under a filter bar goes without it.
- A list that scrolls edge to edge in a dialog undoes the gutter with `-mx-6` and gives it back on each row with `px-6`.
- Panels are `gap-4` apart, and sections with their own headings `gap-6`.
- Steps come from 0.5, 1, 1.5, 2, 2.5, 3, 4, 6 and 8. An in-between value such as `px-3.5` or `p-5` reads as a mistake beside its neighbours.
- A skeleton takes the surface and padding of what it stands for, or the page jumps when it loads.
