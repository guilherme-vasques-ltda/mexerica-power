import { t } from '../../i18n/index.ts'

import type { LinearError, LinearVerb } from '../../../shared/mexerica/linear.ts'

/** One of the four things a Bot may do on a Linear account, in the app's language. */
export function linearVerbLabel(verb: LinearVerb): string {
  switch (verb) {
    case 'read':
      return t('Read|connectionPermission')
    case 'create':
      return t('Create')
    case 'edit':
      return t('Edit')
    case 'comment':
      return t('Comment|linearVerb')
  }
}

export function linearDescription(): string {
  return t(
    'Your Bots read, create, edit and comment on Linear issues for you. The key is kept on the server; the Bot never sees it.',
  )
}

/** Why connecting or changing Linear did not work, in the app's language. Never the raw code. */
export function linearErrorText(reason: LinearError): string {
  switch (reason) {
    case 'disabled':
      return t('An administrator needs to turn on Linear on this server.')
    case 'key_invalid':
      return t('Linear did not accept this key. Copy it again from Linear and paste it here.')
    case 'unavailable':
      return t('This server does not store Linear keys yet. Ask whoever runs it.')
    case 'too_many':
      return t('You reached the limit of 10 Linear accounts.')
    case 'not_found':
      return t('This Linear account is no longer connected.')
    case 'bot_invalid':
      return t('This Bot is no longer available in this team.')
    case 'not_allowed':
      return t('You cannot change this Linear account.')
    case 'reconnect':
      return t('Linear stopped accepting this account. Connect it again.')
    case 'rate_limited':
      return t('Linear is busy right now. Try again in a moment.')
    case 'failed':
      return t('Try again in a moment.')
  }
}
