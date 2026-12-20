// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MODEL_PROFILE_SCHEMA_VERSION } from './types.ts'
import { lookupVariant } from './variants/index.ts'

import type { ModelIdentity, ModelProfile } from './types.ts'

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
  }
}
