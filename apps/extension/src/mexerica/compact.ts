// MEP-1981: `/compact` is an action of the app in every chat, never a message, as on Desktop. The
// server compacts the AI session behind the chat; only what it confirms is shown as done.
import { MexericaApiError } from '../api/mexerica-client'
import { t } from '../shared/i18n'

import type { MexericaClient } from '../api/mexerica-client'
import type { MessageKey } from '../shared/i18n'

const RESULTS: Record<string, MessageKey> = {
  compacted: 'compactDone',
  renewed: 'compactRenewed',
  nothing: 'compactNothing',
  busy: 'compactBusy',
  offline: 'compactOffline',
  unconfirmed: 'compactUnconfirmed',
}
const REFUSALS: Record<string, MessageKey> = {
  conversation_not_found: 'compactNothing',
  compaction_no_session: 'compactNoAi',
  compaction_not_owner: 'compactNotOwner',
  // A server from before this route.
  route_not_found: 'compactOldServer',
}

/** `alone` is the command; `mixed` starts with it but carries more, which would be lost. */
export function compactCommand(text: string, attached = 0): 'alone' | 'mixed' | null {
  if (!/^\/compact(?:\s|$)/i.test(text.trim())) return null

  return text.trim().toLowerCase() === '/compact' && attached === 0 ? 'alone' : 'mixed'
}

export async function compactConversation(
  client: Pick<MexericaClient, 'compactConversation'>,
  sessionId: string,
  teamId: string,
): Promise<string> {
  try {
    const { results } = await client.compactConversation(sessionId, teamId)

    if (!results.length) return t('compactFailed')

    return results
      .map(({ title, result }) => {
        const text = t(RESULTS[result] ?? 'compactFailed')

        return results.length > 1 && title ? `${title}: ${text}` : text
      })
      .join('\n')
  } catch (error) {
    // What `fetch` throws when it cannot reach the server.
    if (error instanceof TypeError && /fetch|network/i.test(error.message))
      return t('compactConnection')
    const code = error instanceof MexericaApiError ? error.code : undefined

    return t((code && REFUSALS[code]) || 'compactFailed')
  }
}
