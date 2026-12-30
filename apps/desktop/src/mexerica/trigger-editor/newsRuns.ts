import { t } from '../../i18n/index.ts'

import type { AgentTriggerNewsRun } from '../../api/agent-trigger-types'

const SHOWN = 5

/** The latest runs, newest first. */
export const shownNewsRuns = (runs: AgentTriggerNewsRun[] = []) => runs.slice(-SHOWN).toReversed()

export function newsRunLabel(result?: AgentTriggerNewsRun['result']) {
  if (result === 'news') return t('Ran, with news')
  if (result === 'no-news') return t('Ran, nothing new')
  if (result === 'failed') return t('Did not finish')

  return t('Result not recorded')
}

export function newsRunsSummary(runs?: AgentTriggerNewsRun[]) {
  const shown = shownNewsRuns(runs)

  if (!shown.length) return t('No runs yet')

  const completed = shown.filter(({ result }) => result === 'news' || result === 'no-news').length
  const failed = shown.filter(({ result }) => result === 'failed').length
  const unconfirmed = shown.length - completed - failed

  return [
    t('Latest runs'),
    completed && t('Completed ({count})', { count: completed }),
    failed && t('Failed ({count})', { count: failed }),
    unconfirmed && t('Unconfirmed ({count})', { count: unconfirmed }),
  ]
    .filter(Boolean)
    .join(' · ')
}
