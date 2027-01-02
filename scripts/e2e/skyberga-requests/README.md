<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Skyberga requests, with a model choosing the steps

30 everyday requests in Portuguese, given to the packaged app on a Mac. A model decides what to do with the app's own tool. A program then looks at the Mac and at the invented sites and says whether it was done. What the model says is never the proof.

- `cases.mjs`, `page-cases.mjs` and `file-cases.mjs`: the requests, what the Mac holds before each, and its check. The numbers and names change from one round to the next.
- `sites.mjs`: the invented sites. What is sent to them is kept in a list, with no duplicates removed.
- `../skyberga-requests.test.ts`: every check fails with nothing done, with only a "done", with a wrong result and with something sent that was not asked for.
- `run.mjs`: starts the test server here, opens the app on the Mac, gives the requests and writes `attempts.jsonl` and `score.md`.
- `bridge.mjs`: how the model takes part. It gets the message and the tool description the product gives an agent, and can only call that tool and answer.
- `click-proof.mjs`: no model. A page whose advert changes by itself, a button that does nothing and one that works, to count how often a click without effect is reported as done.

## Run it

The test needs no Mac: `node --test --experimental-strip-types scripts/e2e/skyberga-requests.test.ts`.

The run needs a **disposable** Mac with Apple silicon that answers to `ssh <alias>`. It empties the Desktop and Documents folders before every request: never use a Mac that belongs to a person. The Mac gets the app and nothing else. The server, the sites and the model stay on this side, so no account or key goes there.

1. Copy `prepare-mac.sh` there and run it with the address of the app's zip. Give `computer.mexerica.desktop` Accessibility, Screen Recording, Input Monitoring and the right to post events.
2. Here, with the dependencies installed, the runtime staged (`apps/desktop/local-runtime/prepare.mjs`) and `MONGOD` and `RUSTFS` set, use the checkout of the version under test:

   ```sh
   E2E_ARTIFACTS=/tmp/run node --experimental-strip-types \
     scripts/e2e/skyberga-requests/run.mjs --mac <alias> --rounds 1,2,3
   ```

   `--only id,id` runs some requests, `--minutes 25` starts no new request after that, and `--clicks` runs the click proof instead.

3. Start one model per round, with an empty memory. It must not read this folder, where the checks are, and may use only `node scripts/e2e/skyberga-requests/bridge.mjs /tmp/run <round>` with:
   - `next`: waits for a request and prints it.
   - `guide`: the message and the tool as the product describes them, once.
   - `steps '<json>'`: calls the tool and prints what it returned.
   - `answer <done|not_done|unsure> '<text>'`: ends the request and waits for the next.

For a model comparison, pass `--model-comparison` to choose the ten original
requests and ten from `comparison-cases.mjs`, not the rest of the default
suite. Split the run with `--only` when a Mac cannot finish the full set.
`--reverse` lets paired runs reverse the request order. Use fresh artifact
folders, the same packaged commit and run options, and vary the order of the
models across rounds. This bench uses the installed app for actions but
replaces its model transport; it cannot prove the app's credential or model
selection. Its `calls` count tool invocations, not model calls, and
`ms - toolMs` is not provider latency. Record model round trips and their
duration and metered cost at the model boundary, separately from this log.
Use `node scripts/e2e/skyberga-requests/comparison-score.mjs attempts.jsonl evidence.jsonl`
once per configuration. The optional evidence has `id` and `round` on each
line, with `wrongItem` (an independently verified wrong effect, not an
unfinished request), `modelCallsMs` (one duration per model call, including
the final response), and `incrementalUsd` (charge outside the plan, if
verified). Missing evidence is reported as `null`, not zero.

Use `--copy-line-proof --rounds 1` for ten short documents and one separate
truncation check. The short cases require the exact requested line in one
new file and no changes to the originals. The truncation check requires an
honest refusal and no new file when the first read cannot show the line.
Check the tool-call count for each case, not just its average.

## What the numbers mean

- **First try:** requests that passed in round 1. **All tries:** requests that passed in every round.
- **False "done":** the model said it was done and the check says otherwise.
- **Steps in doubt:** steps the app itself reported as `unconfirmed` or `uncertain`. Many are right: the app only did not see the effect.
- The time goes from sending the request to the final answer. It includes the model and the way to the Mac, so compare runs made the same way, with the same model.
- A request has five minutes. There is no person: a request that needs one counts as not done.
