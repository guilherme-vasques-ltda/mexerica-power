// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MODEL_PROFILE_SCHEMA_VERSION } from './types.ts'
import { lookupVariant } from './variants/index.ts'

import type { Evidence, ModelIdentity, ModelProfile } from './types.ts'

const opus45Snapshot = 'claude-opus-4-5-20251101'
const opus45Alias = 'claude-opus-4-5'

function opus45Lifecycle(
  { provider, channel, model, operation }: ModelIdentity,
  reviewedAt: string,
) {
  if (
    provider !== 'anthropic' ||
    channel !== 'messages' ||
    operation !== 'chat' ||
    (model !== opus45Snapshot && model !== opus45Alias)
  )
    return

  const evidence: Evidence[] = [
    {
      kind: 'publication',
      reference: 'https://platform.claude.com/docs/en/about-claude/model-deprecations',
      observedAt: reviewedAt,
    },
  ]

  return {
    canonicalModel: opus45Snapshot,
    aliases: [{ id: model === opus45Snapshot ? opus45Alias : opus45Snapshot }],
    withdrawals: [{ effectiveAt: '2027-01-22T00:00:00Z' }],
    fieldSources: { aliases: evidence, canonicalModel: evidence, withdrawals: evidence },
  }
}

export function publishedProfile(identity: ModelIdentity): ModelProfile | undefined {
  const fact = lookupVariant(identity)

  if (fact.status === 'unknown') return
  const reviewedAt = `${fact.reviewedAt}T00:00:00Z`

  return {
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    identity,
    revision: fact.reviewedAt,
    displayName: identity.model,
    reviewedAt,
    published: {
      status: fact.status,
      evidence: [{ kind: 'publication', reference: fact.source, observedAt: reviewedAt }],
    },
    ...opus45Lifecycle(identity, reviewedAt),
  }
}
