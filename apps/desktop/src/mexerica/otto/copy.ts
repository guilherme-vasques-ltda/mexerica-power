import { t } from '../../i18n/index.ts'

import type { OttoNetwork, OttoNetworkId } from '../../../shared/mexerica/otto.ts'

export const ottoDescription = () =>
  t(
    'Posts for X, LinkedIn and Threads in your voice: your Bots write drafts, schedule and see your posting calendar.',
  )

/** Why connecting or changing an Otto account failed, in the app's language. */
export function ottoErrorText(code: string | undefined): string | null {
  switch (code) {
    case 'otto_key_invalid':
      return t('Otto did not accept this key. Copy it again from Otto and paste it here.')
    case 'otto_key_scope':
      return t('This key cannot read your posts. Create a new key in Otto with all permissions.')
    case 'otto_account_exists':
      return t('This Otto account is already connected.')
    case 'otto_account_limit':
      return t('You reached the limit of 10 Otto accounts.')
    case 'otto_forbidden':
      return t('This Otto account has no active plan.')
    case 'otto_rate_limited':
      return t('Otto asked to wait a little. Try again in a minute.')
    case 'otto_unavailable':
      return t('Otto did not answer. Try again in a moment.')
    case 'otto_bot_invalid':
      return t('Choose one of your own Bots in this team.')
    case 'connection_policy_changed':
      return t('Your list of Bots changed. Check it and confirm again.')
    case undefined:
    default:
      return null
  }
}

export function networkName(network: OttoNetworkId): string {
  switch (network) {
    case 'x':
      return 'X'
    case 'linkedin':
      return 'LinkedIn'
    case 'threads':
      return 'Threads'
  }
}

export function networkStatus(status: OttoNetwork['status']): string {
  switch (status) {
    case 'active':
      return t('Connected')
    case 'expired':
      return t('Reconnect in Otto')
    case 'missing':
      return t('Not connected in Otto')
  }
}

export const ottoFootnote = (choosesBots?: boolean) =>
  choosesBots
    ? t(
        'You choose which Bots use each account. A Bot always shows you the final text and asks for your ok in the chat before publishing or scheduling.',
      )
    : t(
        'Each account starts with no Bot allowed. A Bot always shows you the final text and asks for your ok in the chat before publishing or scheduling.',
      )
