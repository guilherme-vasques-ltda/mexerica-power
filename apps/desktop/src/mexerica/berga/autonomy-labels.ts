import { t } from '../../i18n/index.ts'

import { shortTime, suggestion } from './labels.ts'

import type { AutonomyLearning, AutonomyRule } from './types.ts'

/** Why a rule is where it is. One state can have two causes, and the text names both. */
export function ruleReason(rule: AutonomyRule, maxUses: number) {
  switch (rule.status) {
    case 'active':
      return t(
        'You allowed it. It ends at the use limit or the deadline, if you decline an identical request, or if one of the Bots changes.',
      )
    case 'expired':
      return t('The deadline passed, so I ask you again.')
    case 'exhausted':
      return t('It reached {uses} uses, so I ask you again.', { uses: maxUses })
    case 'revoked':
      return t('You turned it off or declined an identical request, so I ask you again.')
    case 'paused':
      return t(
        'The settings, connections or access of one of the Bots changed, so I ask you again.',
      )
    case 'suggested':
      return suggestion(rule)
  }
}

/** When the reason happened, where the server says so. */
export function ruleChangedAt(rule: AutonomyRule) {
  switch (rule.status) {
    case 'active':
      return shortTime(rule.activatedAt)
    case 'expired':
      return shortTime(rule.expiresAt)
    case 'exhausted':
      return shortTime(rule.lastUsedAt)
    case 'revoked':
    case 'paused':
      return shortTime(rule.changedAt)
    case 'suggested':
      return ''
  }
}

export function learningProgress(entry: AutonomyLearning) {
  return entry.approvedAt.length === 0
    ? t('You declined or dismissed it, so the count started again.')
    : t('{count} of 5 approvals in a row', { count: entry.approvedAt.length })
}
