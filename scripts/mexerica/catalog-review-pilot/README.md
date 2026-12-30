# Catalog and skill review pilot

Run the report and tests from the repository root. Both commands work from fixture data, with no network requests or secrets.

```sh
bun --tsconfig-override=apps/backend/tsconfig.json scripts/mexerica/catalog-review-pilot/run.mjs
bun --tsconfig-override=apps/backend/tsconfig.json test scripts/mexerica/catalog-review-pilot/pilot.test.mjs
```

- **Account access.** Compare a complete page sequence against the prior listing for the same source, connection and account. Reject stale, truncated, incomplete and ambiguous input. Report action additions, removals, schema changes, effects and classification changes, and evaluate Agent impact through the existing connection policy. Establish the first baseline silently. The command does not save policies, broaden access or surface live alerts.
- **Versioned skill.** Produce a file-level preview from a named synthetic origin. Bind the review to the full active file set and the proposed package revision. Rejection leaves the active package alone. A conflicting edit or a changed proposal requires a new review. The report only returns an approved preview and leaves installation, execution, persistence and admin permissions to the product's separate workflow.
- **Figma and Canva.** Report capability by capability against the existing Composio action vocabulary and illustrative counterpart declarations. Fixture receipts illustrate successful, denied and incomplete observations, including an export job without a completion receipt. All evidence is synthetic. Action names alone do not establish access to a real file, selection, design or export. Before considering a change of source, validate each required capability on a permitted test account with an independently verified result and compare both credential scopes and runtime behavior.

[Connection policy](../../../apps/backend/src/mexerica/connection-policy.ts) · [Tool revisions](../../../apps/backend/src/mexerica/mcp-discovery/registration.ts) · [Skill revisions](../../../apps/backend/src/mexerica/skill-approval/policy.ts) · [Figma action reference](../../../apps/backend/src/lib/agent/builtin-skills/skills/figma/SKILL.md) · [Canva action reference](../../../apps/backend/src/lib/agent/builtin-skills/skills/canva/SKILL.md)
