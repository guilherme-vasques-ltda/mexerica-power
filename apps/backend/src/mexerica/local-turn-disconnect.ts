import { systemSender } from '@/lib/agent/message-metadata'

import type { UIMessage } from 'ai'

export const LOCAL_TURN_CONNECTION_LOST = 'local-connection-lost'
export const LOCAL_TOOL_RESULT_UNKNOWN =
  'The connection to the computer dropped before this tool reported back. Its result could not be confirmed.'

export function localTurnDisconnectNotice(streamId: string): UIMessage {
  return {
    id: `${streamId}:connection-lost`,
    role: 'user',
    parts: [
      {
        type: 'text',
        text: 'The connection to the computer dropped during this turn. Some output or actions may not be confirmed. The turn was not sent again. Check what happened before repeating the request.',
      },
    ],
    metadata: systemSender('nuphos', 'Nuphos'),
  }
}
