# @apollo/lint

The base lint config every workspace extends (`oxlint.config.ts`, in oxlint's format, which `bun lint` reads), and `anti-slop`, a local JS plugin of type-evidence rules (`anti-slop/`). How workspaces extend the base, suppress a rule and run lint is in [`docs/tooling.md`](../../docs/tooling.md#lint).

## Why anti-slop exists

The rules enforce one idea: parse input once at its I/O boundary into a named type, then keep the types TypeScript infers. Assertions, `unknown` parameters and `typeof` checks are the usual ways code skips that parse, so each rule refuses one of them. Fix a failure by parsing (zod or Effect `Schema`) or by naming the owner's type, not by suppressing the rule.

## Rules

Every rule is an error. `bun lint --explain` only knows built-in rules; what each `anti-slop` rule refuses and wants instead is in its message and in `anti-slop/rules/`.

- An `as` or `<T>` assertion other than `as const` needs a `// SAFETY:` comment stating the checked invariant, right before the assertion or its statement.
- A vendored directory is exempted through an `overrides` entry in the workspace config, as `apps/web` does for `src/components/ui/**`.

## Adding a rule

1. Write it in `anti-slop/rules/<name>.ts` with `defineRule()` from `@oxlint/plugins`, with a `docs.description` and a message that says what to do instead.
2. Register it in the plugin in `anti-slop/index.ts`.
3. Turn it on under `rules` in `oxlint.config.ts`.
4. Add it to the `src/components/ui/**` override in `apps/web/oxlint.config.ts`.
5. Run `turbo lint` and fix or suppress what it finds.

- Nothing lints the rules themselves: this package has no `lint` script, and the base config ignores `anti-slop/**`.
