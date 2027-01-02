# Model profile v1

This module compares evidence without choosing a model or dispatching a request.
Profiles are versioned facts scoped to one model selection, provider, channel
and operation. Observations describe that same identity on a specific
connection. Neither is a new model inventory. Discovery and preferences remain
with their existing owners.

- Pass the current connection scope, delivery versions and UTC time explicitly.
  Do not use credentials, prompts, tool payloads or internal reasoning as
  references or evidence. `selected`, `sent` and `returned` are separate facts.
- Pass the original selection both as `identity` and to `publishedProfile(identity)`.
  `canonicalModel`, when present, identifies the provider's canonical model ID
  within that exact provider, channel and operation. Use it for correlation
  only, not to replace the selected identity, rewrite saved preferences or
  authorize a request. `aliases` lists equivalent IDs for comparing the
  observed IDs to that selection.
- A partial list is not a removal; a listing or advertised capability is not
  authorization. `yes` requires evidence and `no` wins over any positive claim.
  `conditional` and `unknown` are not send permissions. A successful legacy
  chat proof is usable only for explicitly text-only chat. A suggested
  alternative is never applied to the current choice.
- Give `validateProof` a normalized, payload-free receipt and the current
  context. A refused, interrupted, length-limited or otherwise inconclusive
  attempt is not evidence of unsupported capability. A paid receipt requires
  consent for that attempt, not blanket consent for future requests.
- Tool validation uses a closed local JSON Schema subset: typed scalar values,
  scalar enums, numeric and size bounds, homogeneous arrays, and objects with
  declared properties and `additionalProperties: false`. Unsupported keywords
  are rejected. Pass plain decoded JSON values, not raw protocol replies.
- The future executor owns the request revision (a new opaque revision for any
  changed request), approval and dispatch state. It must bind them to the same
  call and update dispatch state atomically. These validators cannot record
  a dispatch, authorize a tool, resume a session or prevent a concurrent send.

Run the pure suite from `apps/desktop`:

```bash
node --experimental-strip-types --test "shared/mexerica/model-profile/*.test.ts"
```
