# Frontend: components, forms, styling and i18n

Conventions for the React side of `apps/web`.

## Components

- Files are `kebab-case.tsx`, grouped by domain under `components/<feature>/`.
- A feature component is `export default function Name(props: Props)` with hooks first and sub-components below it. `components/ui/` and hooks use named exports.
- `components/ui/` is vendored shadcn/ui and exempt from the anti-slop lint rules. Add a missing component with the shadcn CLI ([libraries.md](libraries.md)).
- A dialog that confirms an irreversible mutation is a `ConfirmActionDialog` (`components/confirm-action-dialog.tsx`) handed the caller's `useMutation` result. It can't be closed while the mutation is pending, and a second click before the pending state renders sends nothing.
- A `ConfirmActionDialog` caller's `mutationFn` closes over its props, so a caller that can be reused for another record is keyed by that record's id.

## Objekt card overlays

The chips in a card's corners, and the sheet the top-left one unfolds into, live in `components/objekt/overlay/`.

- Their sizes are the `--spacing-overlay-*` tokens in `styles/tailwind.css`, which are `cqi` lengths, so a chip scales with its card. Whatever renders one sits inside an `@container` the card's width, because without one `cqi` falls back to the viewport and the chip takes its largest size.
- `OverlaySheet` takes its closed width from its `cells` and `facts` counts, a bar's width from its `SheetStatusTick` cell and its `SheetStatus` words as measured (`--status-width`), and its open height from the active pane's measured content (`--pane-height`), because a transition can't run to `fit-content` or `auto`. A header control added without raising `cells` is clipped.
- A sheet's panes mount once `useOverlaySheet()` reports `armed`, the first pointer or focus on that card's chip, so a grid of closed chips renders no rows, lists or mutations.
- What opens and closes a sheet, and where the keyboard's focus goes, is decided in `useOverlaySheet()`, whose comments give the reasons.
- That hook finds a header's controls by attribute: `data-sheet-focus` marks one that can take the focus, and `data-sheet-lead` one whose press doesn't keep a hover-opened sheet open.
- An overlay lays out by its card's width, not the viewport's, at the `card-wide` (170px) and `card-mid` (95px) container breakpoints in `styles/tailwind.css`: under `card-wide` a sheet's actions are icon cells with one-word labels, and under `card-mid` the labels go too. Cards run from about 78px wide (eight columns at the `md` breakpoint) to about 444px (three columns on the widest container), and a phone's are 84 to 121px.

## Objekt effects

COSMO's own card effect for the Reprint Series, the star lift, drawn with WebGL over the flippable card (`components/objekt/objekt-flippable.tsx`). The shader and its motion live in `lib/client/objekt-effects/`.

- A card opened from a reprint is shown as one: the reprint effect and the RS tag. `FlippableObjekt` takes it as `isReprint`, which comes from the copy the card was opened from, through `useMetadataDialog().open()`.
- Any other card whose collection `hasReprint()` (`@apollo/cosmo/reprints`) allows has a sparkles button in its bottom left that switches to that version. It starts off, and isn't labelled RS, because people took that as saying their own copy was a reprint.
- A profile's objekts, stacks, pins and transfers, the market's listings and every trade screen mark a reprint ([where it comes from](database.md#reprints)). Elsewhere a copy's `isReprint` is undefined, because nothing looked it up, so it can still be one.
- Progress puts a sparkles badge on every collection `hasReprint()` allows, owned or not. It says nothing about the copies its owner has.
- `ObjektReprintFrame` puts a still border on a reprint's card in a grid, over everything the card prints, which fades out while the effect draws its own. The effect's glow reaches past the card, so a hovered reprint stops clipping, and anything in a card's corner rounds its own outer corner. The RS tag goes in the top-left corner, under the chip when there is one.
- One reprint marks its whole stack, as in COSMO, and the stack's serial list says which copies are reprints.
- The audio button sits to the right of the reprint one, so the reprint button never moves.
- An effect is for one card at a time. Each card needs a WebGL context, and browsers allow a page only a handful, so a grid plays the reprint effect only on the card under the mouse, and one pooled renderer moves between cards.
- The canvas draws past the card, so a face never clips itself: its contents sit in `FACE_CLIP` wrappers with the canvas between the photo and what is printed over it. What surrounds the card in a scroll container clips its x overflow, or the canvas makes it scroll sideways on a phone.
- The shader has two versions. The full one redraws the photo, which it can only read from a host that sends CORS headers. `OVERLAY` is see-through, for a video, a back drawn by `ObjektBack`, or a photo that failed to load.
- Compiling a shader can take the graphics driver a second or more, so renderers are pooled and outlive their card, and nothing asks for the result until `KHR_parallel_shader_compile` says it is ready. `preloadObjektEffect()` starts it from whatever is about to show the effect.

## UI stack and Base UI

The UI is shadcn/ui in the `base-vega` style on [Base UI](https://base-ui.com/), with Tabler icons.

- Compose a part with another element through its `render` prop (`<DialogTrigger render={<Button variant="outline" />}>`), never `asChild`.
- A part that renders a non-button element needs `nativeButton={false}`, which also adds `role="button"`. Links styled as buttons therefore apply `buttonVariants()` to the `<Link>` itself.
- Never add Radix primitives, because mixing them with Base UI overlays breaks Esc layering and focus traps.
- State attributes are Base UI's (`data-open`, `data-closed`, `data-checked`, `data-active`, `data-popup-open`), not Radix's `data-state`. Style with `data-open:` and friends.

Base UI behaviours that bite:

- Enter transitions run only when `open` changes after mount. Keep overlays mounted and drive `open`, rather than mounting them open.
- Select's `onValueChange` fires when the current value is re-picked, so guard side effects. The account page's language Select skips the current locale, because `setLocale` reloads the page.
- `AlertDialogAction` is a Close part, so a click closes the dialog unless `onClick` calls `event.preventBaseUIHandler()`.
- `Radio.Root` renders a `<span>` unless given `nativeButton` and `render={<button />}`.
- An open popover inserts hidden focus-guard spans (`data-base-ui-focus-guard`) and an `aria-owns` span beside its trigger. `:first-child`-style selectors on the trigger's parent must skip them (`components/ui/button-group.tsx`).
- Drawers dismiss on a fixed swipe rule (past half the height, or at least 0.5 px/ms). A swipe-dismissed drawer must close in the same `onOpenChange` call (reason `"swipe"`) or it springs back.
- `data-base-ui-swipe-ignore` stops a swipe starting on that element (the flippable objekt card).
- A `ScrollArea` capped with `max-h-*` scrolls only when its viewport's `height: 100%` resolves against that cap. Inside a dialog's grid content it does; in a block parent such as a menu group the root also needs `flex flex-col` (`components/lists/add-to-list.tsx`). Never put `overflow-y-auto` on the root instead: the root becomes the scroller, and the viewport's `overscroll-contain` keeps the wheel from reaching it.
- With classic scrollbars, the scroll lock sets `scrollbar-gutter: stable`, which leaves an empty strip that fixed layers can't paint into. Right-side Sheets cover it with the `right-window-edge` utility. Headless Chrome has only overlay scrollbars, so check this in a desktop browser.
- iOS 26+ Safari shows a solid band under open drawers and sheets above its floating toolbar. It is a platform artefact that no CSS moves; don't spend time on it.

## Hydration

Output that differs between server and browser, such as the viewer's timezone or clock, renders only in the browser. Pick the gate by what it wraps:

- A leaf component calls `use(browser(reason))` from `react-dom` inside its own `<Suspense fallback>` (`components/ui/timestamp.tsx`), and so does a wrapper in front of a lazy component that must not load on the server (`BrowserChatPanel` in `components/trades/trade-layout.tsx`). The server sends the fallback and React renders the leaf while hydrating.
- Without that tight `<Suspense>`, `browser()` bails out to the nearest boundary above, which can drop a whole section from the server HTML.
- Inline JSX uses TanStack Router's `<ClientOnly fallback>` (`components/lists/list-header.tsx`). Its children are still built on the server, so keep them cheap.
- `useHydrated()` (`hooks/use-hydrated.ts`) is only for values that aren't JSX, such as a string a chart library draws (`components/gravity/timeline-chart.tsx`). It re-renders its whole component after hydration, so call it in the smallest one.
- A context near the root never changes value as the page hydrates, because React then hydrates every `<Suspense>` under it in one blocking task that freezes a phone. Each component that needs such a value subscribes for itself (`useMediaQuery()` in `hooks/use-media-query.ts`, which is desktop on the server).
- `browser()` bailouts go to `onBrowserBailout`, not `onError`, so they never reach Sentry.
- Dialog and sheet contents never render on the server, because Base UI mounts portals in the browser, so they need no gate.
- A component that reads a sibling DOM node on its first render (`components/portal.tsx`) keeps a `useEffect` + `setState` mount gate instead, because after a client navigation `useHydrated()` is already true before the target exists. Disable `react/set-state-in-effect` on that line.

## Code splitting

The shell and every route file's loader ship to every page ([tanstack.md](tanstack.md#routes) covers route files), so a heavy library that only a few places use is lazy-loaded when it is shown, while ordinary dialogs and UI load with their page.

- Lazy-load a dependency that is large and rarely on screen: a chart behind a tab (the pricing panel in `components/objekt/metadata/metadata.tsx`), dnd-kit only for a grid its viewer can reorder (`components/objekt/pin-reorder.tsx`), a video player.
- Lazy components use `lazyWithPreload()` from `lib/lazy.ts` rather than `React.lazy()`, because it reloads the page once when a deploy removed the chunk, as route chunks do. Call `.preload()` from the trigger's `onPointerEnter` and `onFocus` so the chunk is usually ready when it opens.
- A lazy component's host exposes its `preload` for other files to call (`MetadataSheet.preload`, which cards reach through `useMetadataDialog().preload`), because a component file may export only components. A lazy component preloaded from a file that must not import its host is declared in its own `lazy-*.ts` module (`components/trades/chat/lazy-chat-panel.ts`, which the trade route's loader preloads).
- The React Compiler skips a component whose body contains a dynamic `import()`, which silently drops its memoization (a debounce built in it is then rebuilt on every render). Put the import in a module-level function (`preloadSearchClient` in `components/collection/filter-contexts/objekt-index-filters.tsx`) or a `lazy-*.ts` module.
- A popover or tab keeps its root mounted and lazy-loads only its body, inside `<Suspense fallback={<LazyFallback />}>`, so Base UI's enter transition still runs (`components/notifications/notification-bell.tsx`).
- A dialog rendered once per grid card mounts on the first sign of intent, a `mounted` latch set on hover or tap, so a grid doesn't mount a dialog root per card (`components/objekt/objekt-collection-group.tsx`). It mounts closed, so its enter transition still runs.
- Server-rendered content never starts hidden behind a JS animation such as motion's `initial={{ opacity: 0 }}`, which keeps it invisible until hydration. Use a CSS entrance (`animate-in fade-in-0`) instead (`components/events/event-header.tsx`).
- The client build puts every module the entry statically imports into two chunks (`codeSplitting` in `vite.config.mts`), except the browser Sentry SDK ([tooling.md](tooling.md#sentry)). Libraries go in `vendor`, which keeps its hash across deploys unless a dependency changes, app code starts or stops using a library export, or a module in `vendor` imports from `app` (why TanStack Start's client packages stay in `app`).

## Browser support

- Vite lowers syntax to its default build target but adds no missing built-ins, and iPhones stuck on iOS 15 still visit, so a built-in newer than Safari 15 needs a polyfill.
- Polyfills live in `lib/client/polyfills.ts`, which `src/client.tsx` imports before anything else so they exist before any module runs.

## Client state

- Filters and other shareable view state live in URL search params ([tanstack.md](tanstack.md#routes)).
- Per-page context lives in `providers/` (binder viewer, metadata dialog, theme).
- A profile's target account, pins and locks are read from their queries through `hooks/use-profile.ts`. Its hooks take the query options from the `/@{$username}` layout's route context, so they throw anywhere else.
- `src/store.ts` is the one zustand store, for recent user searches.

## Forms

- Forms use `react-hook-form` with `standardSchemaResolver(schema)`, a `Controller` per field, and `Field` / `FieldLabel` / `FieldError` from `components/ui/field`. `components/auth/account/update-username.tsx` is a small reference.
- Reuse the server function's own Zod schema as the resolver. Seed `defaultValues` with the full payload so identity fields such as `slug` and `tokenId` ride along, bind inputs to the real paths (`entries.${i}.price`) and submit `data` as it is.
- Use a separate client schema only when the form's shape differs from the request (a selection subset). Even then, share the per-field rule from one place (`salePriceSchema`).
- Keep server validators strict and block bad input on the client with the form, not by loosening the server.
- Prefer `useForm` over `useState`-driven dialogs.
- Submit with `mutation.mutate(data, { onSuccess, onError })`. Use `mutateAsync` only when the form needs `formState.isSubmitting` or the result, because a rejection then escapes `handleSubmit` as an unhandled rejection.
- A shared mutation hook that needs form values is generic over `TVariables` (default `void`) and is called as `form.handleSubmit((values) => mutation.mutate(values))` (`hooks/use-add-to-list.ts`). Don't read `form.getValues()` inside a no-argument thunk.

Validation messages:

- A message a user can reach is translated. In web app schemas, write it as `{ error: () => m.key() }`, which resolves in the viewer's locale when the schema runs (`banUserSchema` in `lib/universal/schema/reports.ts`).
- Package schemas can't import `m`, so their messages stay English. The form blocks what a user can reach before submitting, with translated reasons of its own (the listing composer's footer).
- A row-level `.refine` sets its path to `rows.${i}.field` so the error lands on the field.

## Tailwind

Tailwind v4, configured CSS-first in `styles/tailwind.css`, with shadcn tokens in `styles/shadcn.css` and custom utilities such as `container` and `right-window-edge` in `styles/layout.css`.

- Use v4 syntax: `bg-(--my-var)`, not `bg-[var(--my-var)]`, and `oklch` colours.
- `@theme inline` collapses `var()` chains at build time. A token that must be overridable at runtime goes in a non-inline `@theme` block; check the built CSS references your token.
- Merge classes with `cn()` from `lib/utils.ts`. Variants use `cva()` (see `components/ui/button.tsx`).
- `aspect-photocard` is the objekt card ratio.
- Wash a tint into a surface with `color-mix(in oklab, …)`, not `in oklch`. OKLCH interpolates hue, so a small share of a member's colour mixed into a near-grey token keeps mostly the grey's hue: reds turn purple and yellows blue on the dark card.

Typography:

- Font size and tracking come from the theme scale, never arbitrary values like `text-[11px]` or `tracking-[0.14em]`. Round an in-between design value to the nearest step.
- Sizes are `text-xxs` (10px, defined in `styles/tailwind.css`), `text-xs`, `text-sm`, `text-base` and up. Tracking is `tracking-wide`, `tracking-wider` or `tracking-widest`.
- A new custom size needs a `--text-*` token and an entry in the `font-size` class group of `createCn` in `lib/utils.ts`. Without the entry, `cn()` reads the class as a text colour and drops it when a colour class follows.
- A custom `--spacing-*` token needs an entry in `createCn`'s `theme.spacing`. Without it, `cn()` keeps the token's class beside the size it should replace (`w-overlay-cell w-0`) and stylesheet order picks the winner.
- The only arbitrary sizes allowed are computed ones with no scale step: `text-[clamp(...)]`, `text-[length:...]` and `text-[0px]`.
- Small uppercase labels above a value: `text-xxs font-medium tracking-widest text-muted-foreground uppercase`.
- `font-mono` is for numbers and codes (prices, serials, counts, ranks like "#2 of 3"). Labels, headings, links and buttons stay sans, even when uppercase.

Prices:

- A seller's own price keeps its decimals through `formatPrice()`.
- A price converted into the viewer's currency (`useDisplayCurrency()`, `useSaleConversionRate()`) is approximate. It goes through `formatConvertedPrice()`, which drops minor units from 1,000, compacts from 1,000,000, and puts the full value in a `title`.

## i18n

Paraglide JS, with six locales (`en ko ja fr zh-CN zh-TW`) and `en` as the base.

- Every user-visible string is an `m.key()` from `@/i18n/messages`, with the key added to all six `apps/web/messages/*.json` files.
- Paraglide falls back to English at run time for a missing key, so only `tests/messages.test.ts` catches it. That test also fails a plural that uses categories the locale lacks, and a key no file under `src` names literally as `m.key`.
- Plurals use a `countPlural` selector; copy the shape of an existing plural message.
- A count is formatted with `formatCount()` (`lib/client/number.ts`), because a bare `toLocaleString()` uses the server's locale in the HTML and the browser's after it, not the app's.
- A link inside a sentence is markup in every locale (`"ask in the {#link}{appName} Discord{/link}"`), rendered with `<ParaglideMessage message={m.key} inputs={...} markup={{ link: ... }} />` from `@inlang/paraglide-js-react`. Don't split the sentence into several messages, because translators need to move the link.
- Markup names are type-checked, and calling `m.key()` directly returns the text with the markup stripped.
- `src/i18n/` is generated and gitignored. Run `turbo i18n` (or `bun run i18n` in `apps/web`) in a fresh checkout and after merging a branch that added keys, or typecheck fails with TS2339 on `m.*`.
