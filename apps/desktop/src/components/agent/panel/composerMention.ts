// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../../i18n/index.ts'
import { ATLAS_WEB_BASE_URL } from '../../../lib/webBaseUrl.ts'
import { mentionMatches } from '../../../mexerica/mention/query.ts'

import type { AgentCredentialOptions } from '../../../api/agent-credential-types.ts'
import type { AgentConversation } from '../../../api/agent-types.ts'
import type { TeamMember } from '../../../types'

export { matchModels } from '../../../mexerica/mention/modelHint.ts'
export { mentionQuery } from '../../../mexerica/mention/query.ts'

/** Current members whose name, username or email contains the query. */
export function matchMembers(
  members: readonly TeamMember[],
  query: string,
  limit = 6,
): TeamMember[] {
  return members
    .filter(
      (member) =>
        !member.removedAt && mentionMatches(query, [member.name], [member.username, member.email]),
    )
    .slice(0, limit)
}

/** What the @ menu needs of a Bot or task. */
export type MentionSession = Pick<
  AgentConversation,
  'sessionId' | 'title' | 'avatar' | 'agentRuntime' | 'kind' | 'linkedResources'
> &
  Partial<Pick<AgentConversation, 'firstMessage'>> & { externalLinkId?: string }

/** The listed Bots and Tasks, other than `except`, whose title, first message
 *  or linked PR/issue contains the query — in the list's order, newest first.
 *  Channels are not offered: they run no agent to read the link. */
export function matchSessions(
  sessions: readonly MentionSession[],
  query: string,
  except?: string,
  limit = 5,
): MentionSession[] {
  return sessions
    .filter(
      (session) =>
        session.kind !== 'channel' &&
        session.sessionId !== except &&
        mentionMatches(
          query,
          [session.title || session.firstMessage],
          [session.firstMessage, ...(session.linkedResources ?? []).map((r) => r.title)],
        ),
    )
    .slice(0, limit)
}

/** The canonical link to a session — what a session mention sends, so the
 *  agent can read it with `read_conversation` and the chip resolves its title. */
export function sessionMentionUrl(teamId: string, sessionId: string): string {
  return `${ATLAS_WEB_BASE_URL}/teams/${encodeURIComponent(teamId)}/agent/${encodeURIComponent(sessionId)}`
}

/** The viewer's devices whose label contains the query. */
export function matchDevices(
  devices: AgentCredentialOptions['devices'],
  query: string,
  limit = 3,
): AgentCredentialOptions['devices'] {
  return devices.filter((device) => mentionMatches(query, [device.label])).slice(0, limit)
}

/** What tells a device apart in the @ menu: nothing when its label is unique,
 *  otherwise its status and the end of its id. */
export function deviceDetail(
  device: AgentCredentialOptions['devices'][number],
  devices: AgentCredentialOptions['devices'],
): string {
  if (devices.filter((other) => other.label === device.label).length < 2) return ''

  return `${device.available === false ? t('Offline') : t('Online')} · ${device.deviceId.slice(-4)}`
}
