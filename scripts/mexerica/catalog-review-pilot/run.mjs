// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { observeAccess } from './access.mjs'
import { compareCoverage } from './coverage.mjs'
import {
  account,
  actions,
  afterAccess,
  afterSkill,
  beforeAccess,
  beforeSkill,
  capabilities,
  policies,
  probes,
} from './fixtures.mjs'
import { proposeSkill, reviewSkill } from './skill.mjs'

const { baseline } = observeAccess(undefined, beforeAccess, policies)
const access = observeAccess(baseline, afterAccess, policies)
const proposal = proposeSkill(beforeSkill, afterSkill)
const review = reviewSkill(beforeSkill, proposal, {
  revision: proposal.reviewRevision,
  decision: 'approve',
})
const coverage = Object.entries(capabilities).flatMap(([provider, names]) =>
  compareCoverage(actions, probes, { provider, account, capabilities: names }),
)

console.log(
  JSON.stringify(
    {
      mode: 'synthetic-review',
      access: access.changes,
      skill: {
        proposal: proposal.changes,
        review: review.status,
        activeVersion: review.current.version,
      },
      coverage,
    },
    null,
    2,
  ),
)
