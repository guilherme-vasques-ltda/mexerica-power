// Whether the plugin platform has switched Gmail off for someone. The Gmail accounts, grants and
// the owner's approval stay the authority; this only ever takes something away. A switch by team,
// owner, Bot or account stops catalog, calls, proposals and the final send alike.
import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { ReviewChanged } from './gmail-review-composio'
import { createLegacyOverlay } from './plugins/platform/legacy-overlay'
import { GMAIL_ID } from './plugins/platform/registry'
import { pluginStore } from './plugins/platform/store'

import type { LocalState } from './gmail-review-snapshot'
import type { OriginBinding } from './gmail-review-store'
import type { PolicyDeps } from './plugins/platform/policy'

export type GmailAsker = { teamId: string; userId: string; botId?: string; accountId?: string }

/** True while the team, the owner, the Bot or the account is switched off. */
export type GmailSuspension = (asker: GmailAsker, operation?: 'read' | 'send') => Promise<boolean>

const RESOURCE = 'Gmail message'

export function createGmailSuspension(options: {
  enabled: () => boolean
  store: PolicyDeps['store']
}): GmailSuspension {
  const restricted = {
    read: createLegacyOverlay({
      ...options,
      ids: [GMAIL_ID],
      action: { operation: 'read', resource: RESOURCE },
    }),
    send: createLegacyOverlay({
      ...options,
      ids: [GMAIL_ID],
      action: { operation: 'send', resource: RESOURCE },
    }),
  }

  return (asker, operation = 'read') =>
    restricted[operation](
      {
        teamId: asker.teamId,
        userId: asker.userId,
        botId: asker.botId,
        channelId: asker.accountId,
      },
      GMAIL_ID,
    )
}

export const gmailSuspended = createGmailSuspension({
  enabled: () => config.mexericaPluginPlatform.enabled,
  store: pluginStore,
})

export type GmailOperation = 'read' | 'send'

/** Refuses when any of the operations is switched off; a send-only denial must stop a send. */
export async function requireGmailAvailable(
  asker: GmailAsker,
  suspended: GmailSuspension = gmailSuspended,
  operations: readonly GmailOperation[] = ['read'],
): Promise<void> {
  for (const operation of operations) {
    if (await suspended(asker, operation)) {
      throw new AppError(403, 'plugin_suspended', 'Gmail is switched off for this Bot')
    }
  }
}

/**
 * The review's local check with the final say of the platform: every time the proposal is made
 * and again right before the send, a switch-off refuses it as a changed state. Nothing is sent.
 */
export function withGmailSuspension<T extends LocalState>(
  local: (origin: OriginBinding, selection: string | null) => Promise<T>,
  suspended: GmailSuspension = gmailSuspended,
) {
  return async (origin: OriginBinding, selection: string | null): Promise<T> => {
    const state = await local(origin, selection)

    if (
      await suspended(
        {
          teamId: origin.tid,
          userId: origin.own,
          botId: state.botId,
          accountId: state.credentialId,
        },
        'send',
      )
    ) {
      throw new ReviewChanged('plugin_suspended')
    }

    return state
  }
}
