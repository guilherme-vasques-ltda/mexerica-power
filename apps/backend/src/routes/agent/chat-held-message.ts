import { AppError } from '@/lib/errors'
import { assertNotHeldMessage } from '@/mexerica/computer-wait/store'

import type { AgentChatBody } from './types'

export async function assertNotHeldChat(body: AgentChatBody, teamId: string | undefined) {
  if (body.computerWait)
    throw new AppError(409, 'computer_wait_not_eligible', 'Use the computer wait endpoint')
  const tail = body.messages.at(-1)

  if (!body.resume && teamId && tail?.role === 'user' && typeof tail.id === 'string')
    await assertNotHeldMessage(teamId, body.id, tail.id)
}
