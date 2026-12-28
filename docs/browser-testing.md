# Browser testing

How to check a change in a real browser with agent-browser; [testing.md](testing.md) covers when to check in the browser instead of writing a test.

## Builds

- Check against a production build. The Vite dev server reloads the page on first load while it optimizes dependencies, and has other dev-only quirks.
- `VITE_*` values are fixed at build time. A build served on a different port needs `VITE_BASE_URL` set to that port before it is built, or sign-in fails and pages hang.
- Open the app at exactly `http://<VITE_BASE_URL>`, even on the machine serving it. On any other host or port sign-in fails, because it isn't a trusted origin, and collection search fails, because Typesense's CORS setting allows only that origin.
- When `VITE_BASE_URL` isn't `localhost`, the page isn't a secure context, so `navigator.clipboard` is missing and copy buttons do nothing. Check those on a `localhost` build.
- Browsers scope cookies by host, not port, so signing in on one port signs you in on every port of that host.

## Accounts and data

- Sign in with the staff seed accounts ([auth.md](auth.md#testing-locally)).
- Use `find role button click --name "Sign in" --exact`. Without `--exact` it also matches "Sign in with Discord".
- Prefix QA binders and lists with `qa `, so they are easy to find and delete. Their names allow only letters, numbers and spaces.

## Emulation

- Headless Chrome ignores CDP hover emulation, so Tailwind `hover:` styles only apply when Chrome is launched with `--blink-settings=primaryHoverType=2`. Because agent-browser's `--args` splits on commas, pass only one `key=value` to `--blink-settings`.
- `set device "iPhone 14"` sets the viewport and pixel ratio, but not touch. For touch, enable `Emulation.setTouchEmulationEnabled` from a CDP script that stays connected, and send `Input.dispatchTouchEvent` `touchStart` and `touchEnd` events at the element's centre.
- Don't use `Emulation.setEmitTouchEventsForMouse`, because it makes `click` hang. Under touch emulation, mouse drags also fail with `pointercancel`.
- Pass explicit `timestamp`s on synthetic swipe events so gesture code doesn't read them as a slow drag. Omit `timestamp`s when testing native scroll containers, because timestamped events barely move them.
- Many components prefetch on `onPointerEnter`. Send pointer events to trigger it; a synthetic `mouseover` does nothing.
- Headless Chrome never freezes a hidden tab. Desktop Chrome can freeze background tabs, which closes their WebSockets, so freeze a page with `Page.setWebLifecycleState` (`frozen`, then `active`) from a CDP script.
- A page thawed that way stays `hidden` until its tab is selected again, so open another tab first and switch back to fire `visibilitychange`.

## Loading states

- To see a page's skeletons, hold its server functions: enable CDP's `Fetch` domain for `*_serverFn*` and `*/api/auth/*`, call `window.__TSR_ROUTER__.navigate({ href })` from another page, then continue the paused requests one at a time.
- Compare each block's top and height before and after a response lands. A skeleton built from the parts of the real thing (`components/trades/my-trades-skeleton.tsx`) stays in step by itself; one with fixed heights has to be checked whenever the padding or type size of what it stands for changes.

## Drag and drop

dnd-kit only starts a drag after the mouse moves 8 px with the button held, so a plain `drag @a @b` does nothing.

1. `set viewport 1800 1000`, then `scrollintoview` the item you want to drag.
2. Read the source and target centres with `get box @ref`. `--json` prints nothing here.
3. `mouse move` to the source, then `mouse down left`.
4. Send 6–8 `mouse move`s towards the target, waiting about 80 ms between them.
5. `mouse up left`.
6. Take a new snapshot before the next drag, because refs go stale when the list re-renders.

## Measuring performance

- Don't use `react renders`, because it reports false remounts and production builds minify component names. Instead, add a temporary `console.count` and read it with `agent-browser console`, or summarise a `profiler` trace by its `RunTask` and `FunctionCall` events on `CrRendererMain`.
- The CPU profiler takes 60–250 ms to start, and that cost lands in the first JS task after `profiler start`, which makes the next interaction look slow. Run a throwaway `eval "1"` and wait about 900 ms before measuring.
- `vitals` reports INP only when the page was opened with `vitals <url>` before you interact.
- agent-browser has no CPU throttling command. Enable `Emulation.setCPUThrottlingRate` from a CDP script that stays connected; the setting lasts across reloads.
- Turn React DevTools off for timing traces, because it adds work to every commit.
- Calling `document.getAnimations()` every frame forces style and layout. To wait for animations, wrap `Element.prototype.animate` instead, and skip infinite ones (`getComputedTiming().endTime === Infinity`).
- Long gaps between frames only mean jank while the page is moving, so measure scrolling by scrolling a few pixels every frame instead of calling `scrollBy` once.

## Finding things on the page

- Objekt cells aren't `<button>`s, but `find role button --name "View objekt" --exact` finds them.
- The router's state is in `window.__TSR_ROUTER__.stores`.
- An objekt grid takes its column count from the viewer's account in the query cache. To check a page across column counts without saving the setting each time, set `user.gridColumns` on the `["current-account"]` query through `window.__TSR_ROUTER__.options.context.queryClient`.
