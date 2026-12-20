# @mexerica/redaction

The rules that clean every error report, telemetry exception and support report before it
leaves the Desktop (main process and window) or the server. Pure TypeScript with no Node or
browser API, so both sides import the same file.

- `redactText(text)` hides the person's name in home-folder paths (macOS, Linux, Windows and
  WSL), user names and passwords inside links, sensitive link parameters, `Authorization`,
  `Cookie` and `Set-Cookie` headers, `Bearer` values, secret assignments, private key blocks and
  well-known key formats.
- `redactDeep(value)` returns a cleaned copy of any value: every string through `redactText`,
  every value under a secret-looking key hidden whole (numbers and booleans stay, so counts
  survive), Errors kept as Errors with message, stack, cause and own fields cleaned. It stops at
  `MAX_DEPTH` levels and at cycles, and never changes the original.
- `stripInvisibleChars(text)` (`./invisible-chars`) removes hidden characters used to smuggle
  instructions (Unicode tags, bidi overrides, stray variation selectors) and keeps valid emoji,
  keycaps and joiners.

`src/cases.ts` is the one table of cases. This package, the server
(`apps/backend/src/mexerica/redaction`, `lib/posthog.ts`, support reports) and the Desktop
(`electron/analytics.ts`, `src/mexerica/redaction`) each run it against their own pipeline, so a
case added there is proven on every side. Add a case whenever a new kind of leak shows up.

The server runs its own secret scanner first (`redactReportText`), so it may hide more than
these rules; the table only requires that nothing in `secrets` survives anywhere.

```sh
node --test --experimental-strip-types src/*.test.ts
```
