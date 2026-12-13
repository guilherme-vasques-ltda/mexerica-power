// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { BergaError } from './client'

import type { AutopilotDiagnoseResult } from './contract'

export type AutopilotNotice = { kind: 'info' | 'success' | 'error'; text: string }

function partialDiagnoseText(succeeded: number, created: number, failed: number): string {
  if (created > 0) {
    return succeeded === 1
      ? t('Checked 1 task · {created} to review ({failed} failed)', { created, failed })
      : t('Checked {checked} tasks · {created} to review ({failed} failed)', {
          checked: succeeded,
          created,
          failed,
        })
  }

  return succeeded === 1
    ? t('Checked 1 task · nothing needs attention ({failed} failed)', { failed })
    : t('Checked {checked} tasks · nothing needs attention ({failed} failed)', {
        checked: succeeded,
        failed,
      })
}

export function diagnoseSuccessNotice(result: AutopilotDiagnoseResult): AutopilotNotice {
  if (result.checked === 0) {
    return {
      kind: 'info',
      text:
        result.proposals.length > 0
          ? t('No new stalled private tasks found.')
          : t('No stalled private tasks found.'),
    }
  }
  const succeeded = Math.max(0, result.checked - result.failed)

  if (succeeded === 0) return { kind: 'error', text: t('Could not check stalled tasks.') }
  if (result.failed > 0)
    return { kind: 'info', text: partialDiagnoseText(succeeded, result.created, result.failed) }
  if (result.created > 0) {
    return {
      kind: 'success',
      text:
        succeeded === 1
          ? t('Checked 1 task · {created} to review', { created: result.created })
          : t('Checked {checked} tasks · {created} to review', {
              checked: succeeded,
              created: result.created,
            }),
    }
  }

  return {
    kind: 'info',
    text:
      succeeded === 1
        ? t('Checked 1 task · nothing needs attention')
        : t('Checked {checked} tasks · nothing needs attention', { checked: succeeded }),
  }
}

export function diagnoseErrorNotice(error: unknown): AutopilotNotice {
  if (error instanceof BergaError && error.status === 409) {
    if (error.code === 'berga_runtime_offline')
      return { kind: 'info', text: t('The computer running Berga is offline.') }
    if (error.code === 'berga_runtime_login_required')
      return {
        kind: 'info',
        text: t('Sign in to your AI account before checking stalled tasks.'),
      }
    if (error.code === 'berga_runtime_unsupported')
      return {
        kind: 'info',
        text: t('Update your computer or turn on IA do Mexerica to check stalled tasks.'),
      }

    return {
      kind: 'info',
      text: t('Connect a computer with an AI account to check stalled tasks.'),
    }
  }

  return { kind: 'error', text: t('Could not check stalled tasks.') }
}
