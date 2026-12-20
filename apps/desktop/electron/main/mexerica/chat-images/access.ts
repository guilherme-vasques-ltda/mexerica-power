import { callJson } from '../../../agent/http.ts'

import type { ChatImageScope } from '../../../../src/mexerica/chat-images/contract.ts'
import type { SignedIn } from '../../../account-request.ts'
import type { Conversation } from '../../../agent/types.ts'

export async function canUseChatImages(
  account: SignedIn,
  { teamId, sessionId }: ChatImageScope,
  read = callJson<Pick<Conversation, 'isOwner' | 'readOnly' | 'sessionId' | 'teamId'> | null>,
) {
  try {
    const query = new URLSearchParams({ teamId, messages: 'omit', tail: '1', runtimeState: 'omit' })
    const detail = await read(
      'GET',
      `/agent/conversations/${encodeURIComponent(sessionId)}?${String(query)}`,
      undefined,
      5_000,
      account,
    )

    return (
      !account.signal.aborted &&
      detail?.isOwner === true &&
      detail.readOnly === false &&
      detail.teamId === teamId &&
      detail.sessionId === sessionId
    )
  } catch {
    return false
  }
}
