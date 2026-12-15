# One-shot guidance pilot

This pilot is a local simulation. No product route, runtime, provider, setting,
usage writer, or client protocol is connected to it. There is no collection,
charge, model change, or grant of permission.

## Turn boundary

- Use a server-authored policy scoped to one team and Bot; missing policy or
  explicit opt-in leaves the turn unchanged. Eligibility also requires consent
  and human chat, a matching executor selection, and the policy's named advice
  adapter. Other channels and manual overrides remain untouched.
- Two consecutive matching failure codes in the same step, without progress,
  or a classified pre-action risk can trigger guidance at a safe checkpoint.
  Replayed or out-of-order observations are ignored; progress, approval wait,
  refusal and cancellation break a failure streak. An unsupported pause is
  not an invitation to insert another message.
- The input to the adapter is limited to classified codes. There is no prompt,
  history, tool, permission decision, or free-form answer. Accepted advice is
  a list of bounded suggestions, a precaution and a stop condition. It never
  grants permission or changes the approval path.
- The per-turn ledger acquires the only advice reservation synchronously,
  preserving the amount set aside for execution. The quote must be known and
  fit the policy and available turn balance. A matching receipt settles it
  once; an amount already in executor quota does not get a separate usage
  entry. Unknown or contradictory receipts leave the amount reserved.
- A check that becomes obsolete never produces usable advice. The response
  must pass validation within eight seconds and at most 500 output tokens.
  Cancellation, invalidation and timeout abort the request. An authoritative
  late receipt can still settle the hold without altering the turn.

The in-process ledger follows the existing reserve-then-reconcile pattern,
but cannot prove durability, multi-replica ownership or collection of actual
usage. The existing runtime usage writer still records only normal turn usage.
Production use would require a proven safe checkpoint, consent, isolated
transport and pricing, plus an atomic, durable turn reservation and receipt
boundary. No existing client sees a new capability or has any new data to save.

## Reproduce the comparison

From `apps/backend`:

```sh
bun --no-env-file test src/mexerica/advisor
bun --no-env-file -e 'import { runExperiment } from "./src/mexerica/advisor/experiment"; console.log(JSON.stringify(await runExperiment(), null, 2))'
```

Each strategy processes the same 13 synthetic tasks: normalize a list of
numbers without changing order or multiplicity, and identify rejected input
positions. Each task has independent expected values and rejection positions.
One check each covers values, rejected positions and range. An outcome is valid
only if it passes all three. Quality is the fraction of checks passed over
all tasks; no output fails all checks. Recovery means an invalid first
attempt followed by a valid result. Nearest-rank p95 includes failed tasks.
All attempts, including failures and guidance, enter the total cost divided by
valid results. Costs are fictional integer units; elapsed time is simulated.

The stubs are deliberately simple: the executor has a fast integer path. In
the combined strategy, a valid suggestion can prompt its alternate parse.
The strong stub can additionally parse explicitly signed positives. These
rules and the fixed attempt costs/latencies are assumptions, not observations
of models. The comparison is a reproducible exercise, not evidence of savings
or of equivalent quality.

## Desktop preview

`apps/desktop/test-fixtures/advisor/` reuses Desktop's settings rows and
controls with dummy chat and usage entries. It is not an app route and has no
backend endpoint. The switch starts off; query `?sem-capacidade` verifies that
the fixture hides all new UI when no capability is provided. Build it from
`apps/desktop` with `pnpm exec vite build --config test-fixtures/advisor/vite.config.mjs --outDir <scratch-directory>`,
then serve those static files locally. The built preview blocks network calls.
