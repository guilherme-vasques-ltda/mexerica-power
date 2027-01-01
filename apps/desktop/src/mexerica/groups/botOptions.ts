// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import type { ChannelAgent } from '../../api/channel-face'
import type { MentionSession } from '../../components/agent/panel/composerMention'
import type { MentionOption } from '../../components/agent/panel/composerMentionChips'
import type { TeamMember } from '../../types'

/** Older servers only understand plain @names. External Bots use their bridge instead. */
export function botOptions(
  session: MentionSession,
  agents?: ChannelAgent[],
  members?: TeamMember[],
): MentionOption[] {
  const agent = agents?.find((bot) => bot.sessionId === session.sessionId)

  if (!agent?.mentionModes || agent.externalLinkId) return [{ kind: 'session', session }]
  // In a project's chat an @ always calls the Agent (MEP-2961).
  if (agent.callOnly) return [{ kind: 'session', session, mode: 'wake' }]
  const owner = members?.find((person) => person.id === agent.ownerId)
  const name = owner?.name || agent.ownerName || owner?.email || agent.ownerId.slice(-6)
  const modes = agent.inactiveGuest ? (['reference'] as const) : (['wake', 'reference'] as const)

  return modes.map((mode) => ({
    kind: 'session',
    session,
    mode,
    detail: [
      mode === 'wake' ? t('Call Bot') : t('Mention only'),
      name,
      agent.inactiveGuest && t('Inactive'),
    ]
      .filter(Boolean)
      .join(' · '),
  }))
}
