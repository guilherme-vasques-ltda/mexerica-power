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
