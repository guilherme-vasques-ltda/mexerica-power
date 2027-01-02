// Waking a paused Box in steps, by the time since the request: a short wait, then a slow
// one, then a failure the person can act on. The restart is still followed after that
// (BOX_RESTART_TIMEOUT_MS): a host that comes back late is still shown back.
import { t } from '../../i18n/index.ts'

import type { BoxRestartKind } from '../../views/settings/boxRestartPresentation.ts'

export type BoxWakePhase = 'waking' | 'slow' | 'failed'

export const BOX_WAKE_SLOW_MS = 15_000
export const BOX_WAKE_FAILED_MS = 2 * 60_000

/** The step a restart is in after `elapsedMs`. An update is never failed here: it may take longer. */
export function boxWakePhase(kind: BoxRestartKind, elapsedMs: number): BoxWakePhase {
  if (elapsedMs < BOX_WAKE_SLOW_MS) return 'waking'
  if (kind === 'resume' && elapsedMs >= BOX_WAKE_FAILED_MS) return 'failed'

  return 'slow'
}

/** The card's status for that step. */
export function boxWakeLabel(kind: BoxRestartKind, phase: BoxWakePhase): string {
  if (phase === 'failed') return t('Could not wake it up')
  if (phase === 'slow') return t('Taking longer than usual…')

  return kind === 'update' ? t('Updating, restarting…') : t('Resuming…')
}
