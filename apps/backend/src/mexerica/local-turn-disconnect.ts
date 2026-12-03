import { systemSender } from '@/lib/agent/message-metadata'

import type { UIMessage } from 'ai'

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
