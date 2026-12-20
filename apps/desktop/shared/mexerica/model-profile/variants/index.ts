// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { anthropic } from './anthropic.ts'
import { google } from './google.ts'
import { meta } from './meta.ts'
import { openai } from './openai.ts'
import { xai } from './xai.ts'

import type { VariantEvidence, VariantQuery, VariantRule } from './rule.ts'

export type { Operation, VariantEvidence, VariantQuery, VariantStatus } from './rule.ts'

const rules = new Map<string, readonly VariantRule[]>([
  ['anthropic', anthropic],
  ['google', google],
  ['meta', meta],
  ['openai', openai],
  ['xai', xai],
])

export function lookupVariant({
  provider,
  channel,
  model,
  operation,
}: VariantQuery): VariantEvidence {
  for (const entry of rules.get(provider) ?? []) {
    if (
      entry.models.includes(model) &&
      entry.channels.includes(channel) &&
      Object.hasOwn(entry.operations, operation)
    ) {
      const status = entry.operations[operation]

      if (status) return { status, source: entry.source, reviewedAt: entry.reviewedAt }
    }
  }

  return { status: 'unknown', source: null, reviewedAt: null }
}
