// A topic is opened, or given another model, beside the engine its Bot is on, and a Bot that changes
// engines takes its topics along. So only one of these runs at a time. It is not the Bot's own run
// that is reserved: a topic can be opened while the Bot answers.
import { setTimeout as delay } from 'node:timers/promises'

import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { AppError } from '@/lib/errors'
import { busy, topicsOf } from '@/mexerica/engine/idle'

import { getBotTopicRoot } from './root'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Root = AgentConversation & { teamId: string }

const WAIT_MS = 100
const TRIES = 100

/** Runs `work` on the Bot as it is once nothing else changes its topics. */
export async function whileTopicsHeld<T>(bot: Root, work: (bot: Root) => Promise<T>): Promise<T> {
  const { sessionId, userId, teamId } = bot
  let release = await claimAgentRunForSession(userId, topicsOf(sessionId))

  for (let tried = 1; !release && tried < TRIES; tried++) {
    await delay(WAIT_MS)
    release = await claimAgentRunForSession(userId, topicsOf(sessionId))
  }
  if (!release) throw busy()
  try {
    const now = await getBotTopicRoot(sessionId, { userId, teamId })

    if (!now) throw new AppError(404, 'not_found', 'Bot not found')

    return await work(now)
  } finally {
    release()
  }
}
