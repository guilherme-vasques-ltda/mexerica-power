import { AtlasHttpError, callJson } from '../../../agent/http.ts'

import type { ChatImageScope } from '../../../../shared/mexerica/chat-images.ts'
import type { SignedIn } from '../../../account-request.ts'
import type { Conversation } from '../../../agent/types.ts'

export type ChatImageAccess = 'allowed' | 'denied' | 'unreachable'

export async function chatImageAccess(
  account: SignedIn,
  { teamId, sessionId }: ChatImageScope,
  read = callJson<Pick<Conversation, 'isOwner' | 'readOnly' | 'sessionId' | 'teamId'> | null>,
): Promise<ChatImageAccess> {
  try {
    const query = new URLSearchParams({ teamId, messages: 'omit', tail: '1', runtimeState: 'omit' })
    const detail = await read(
      'GET',
      `/agent/conversations/${encodeURIComponent(sessionId)}?${String(query)}`,
      undefined,
      5_000,
      account,
    )

    return !account.signal.aborted &&
      detail?.isOwner === true &&
      detail.readOnly === false &&
      detail.teamId === teamId &&
      detail.sessionId === sessionId
      ? 'allowed'
      : 'denied'
  } catch (error) {
    if (account.signal.aborted) return 'denied'
    if (
      error instanceof AtlasHttpError &&
      error.status < 500 &&
      error.status !== 408 &&
      error.status !== 429
    )
      return 'denied'

    return 'unreachable'
  }
}
