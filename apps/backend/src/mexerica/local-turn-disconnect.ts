import { randomUUID } from 'node:crypto'

import { systemSender } from '@/lib/agent/message-metadata'

import type { UIMessage } from 'ai'

const noticesByRun = new WeakMap<object, UIMessage>()

export function localTurnDisconnectNotice(run: object): UIMessage {
  const existing = noticesByRun.get(run)

  if (existing) return existing
  const notice: UIMessage = {
    id: `local-turn-disconnect:${randomUUID()}`,
    role: 'user',
    parts: [
      {
        type: 'text',
        text: 'The connection to the computer dropped during this turn. Some output or actions may not be confirmed. The turn was not sent again. Check what happened before repeating the request.',
      },
    ],
    metadata: systemSender('nuphos', 'Nuphos'),
  }

  noticesByRun.set(run, notice)

  return notice
}
