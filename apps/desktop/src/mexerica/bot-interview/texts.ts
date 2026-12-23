import { t } from '../../i18n'

import type { Interview, InterviewFailure } from '../../../shared/mexerica/bot-interview'

export const failureText = (failure: InterviewFailure | undefined): string =>
  ({
    unsupported: t('This Bot’s computer needs an update before it can be interviewed.'),
    offline: t('The computer that runs this Bot is offline. Turn it on and try again.'),
    sign_in: t('This Bot’s AI asks you to sign in again.'),
    timeout: t('The AI took too long to answer.'),
    no_answer: t('The AI did not answer. Try again.'),
  })[failure ?? 'no_answer']

export function statusText(item: Interview): string {
  if (item.status === 'running') return t('Answering…')
  if (item.status === 'failed') return t('Did not answer')
  if (item.status === 'cancelled') return t('Stopped')
  if (!item.verdict) return t('Waiting for your verdict')
  if (item.verdict === 'improve') return t('Needs adjusting')

  return item.current ? t('Passed') : t('Passed before the instructions changed')
}

/** The server's stable codes in the app's language; anything else keeps the usual error text. */
export function refusalText(code: string | undefined): string | undefined {
  switch (code) {
    case 'interview_unsupported':
      return failureText('unsupported')
    case 'interview_offline':
      return failureText('offline')
    case 'interview_sign_in':
      return failureText('sign_in')
    case 'interview_timeout':
      return failureText('timeout')
    case 'interview_no_answer':
      return failureText('no_answer')
    case 'interview_running':
      return t('Another case is still running. Wait for it or stop it.')
    case 'interview_limit':
      return t('You reached today’s limit of tests. Try again tomorrow.')
    case 'secret_not_allowed':
      return t('Use made-up data, without passwords or keys.')
    case undefined:
    default:
      return undefined
  }
}
