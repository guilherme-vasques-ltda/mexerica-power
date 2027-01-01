// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { call } from '../../../atlas/client.ts'
import type { OpenedChat } from './host-wire.ts'

type Scope = { teamId: string; deviceId: string; locale: string }

/**
 * Skyberga's own conversation on this Mac, the same one every time. The server makes it the first
 * time, so asking again changes nothing.
 */
export async function openOwnChat(
  request: typeof call,
  { teamId, deviceId, locale }: Scope,
): Promise<OpenedChat & { savedHelp?: true }> {
  let status = 0

  try {
    const chat = await request<{ conversationId?: unknown; savedHelp?: unknown }>(
      'POST',
      `/teams/${encodeURIComponent(teamId)}/skyberga/chat`,
      { deviceId, locale },
      {
        retry: true,
        timeoutMs: 6000,
        onHttpError: (code) => {
          status = code
        },
      },
    )

    return typeof chat.conversationId === 'string' && chat.conversationId
      ? { conversationId: chat.conversationId, ...(chat.savedHelp === 1 && { savedHelp: true }) }
      : { refused: 'unreachable' }
  } catch {
    // 404: the server has no Skyberga, or does not know this Mac as the person's own.
    if (status === 404) return { refused: 'not_offered' }

    return { refused: status === 403 ? 'not_seen' : 'unreachable' }
  }
}
