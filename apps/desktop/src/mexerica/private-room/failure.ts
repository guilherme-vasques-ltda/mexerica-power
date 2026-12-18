// Incognito failures in the person's language (MEP-396). Main sends one
// stable `private_*` code (electron/mexerica/private-room-failure.ts); any
// other code, or none, reads as one plain sentence, never the raw text.
import { t } from '../../i18n/index.ts'

export function privateFailureText(code: string | undefined): string {
  switch (code) {
    case 'private_no_vault_device':
      return t('Add this computer to your Vault first, in Settings › Vault.')
    case 'private_no_host':
      return t(
        "The Bot's computer is not in your Vault yet. Open Mexerica on that computer and add it in Settings › Vault.",
      )
    case 'private_host_changed':
      return t(
        "The Bot's computer changed since you confirmed it. For your safety, incognito stays closed.",
      )
    case 'private_unavailable':
      return t('This server does not offer incognito yet.')
    case 'private_room_full':
      return t('This incognito chat is full. Start a new one.')
    case undefined:
    default:
      return t('Incognito did not work this time. Check your connection and try again.')
  }
}

/** What the Bot's computer sends back when it has no agent to ask. */
export const hostUnavailableText = () =>
  t(
    "The Bot's computer could not answer. Check that Mexerica is open there with Claude Code ready, then try again.",
  )
