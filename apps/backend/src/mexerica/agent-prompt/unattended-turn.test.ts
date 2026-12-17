import '@/routes/agent'

import { afterAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { systemSender } from '@/lib/agent/message-system-sender'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { createAgentRun } from '@/routes/agent/run-registry'

import type { UIMessage } from 'ai'

const memory = portabilityDb()

useDb({ db: () => memory })

const { preparePreviewTurn } = await import('@/routes/agent/chat-preview-prepare')

const TEAM = new ObjectId().toHexString()
const SESSION = 'automation'

memory.rows('agent_conversations').push({
  sessionId: SESSION,
  userId: 'owner',
  teamId: TEAM,
  title: 'Resumo',
})

const previous = config.mexericaAgentCorePrompt

afterAll(async () => {
  config.mexericaAgentCorePrompt = previous
  await clearPendingUserMessages('owner', SESSION)
})

const fire: UIMessage = {
  id: 'fire',
  role: 'user',
  metadata: systemSender(`${TRIGGER_SENDER_PREFIX}${new ObjectId().toHexString()}`, 'Resumo'),
  parts: [{ type: 'text', text: 'Resuma os pedidos novos.' }],
}

async function lead(channelTurn = false) {
  config.mexericaAgentCorePrompt = true
  const prepared = await preparePreviewTurn(
    {
      run: createAgentRun('owner', SESSION, `stream-${crypto.randomUUID()}`),
      sessionId: SESSION,
      teamId: TEAM,
      userId: 'owner',
      actorUserId: 'owner',
      origin: 'trigger',
      channelTurn,
      messages: [fire],
      firstMessage: '',
      locale: 'pt-BR',
      endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
    },
    `request-${crypto.randomUUID()}`,
  )

  await prepared.clearActiveTurn()

  return prepared.message
}

test("an automation's fire alone runs as an unattended turn", async () => {
  expect(await lead()).toContain('<nuphos_unattended_run>')
})

test("a queued message that joins the fire's turn keeps it attended", async () => {
  const queued = buildPendingUserMessage({ renderedText: 'from Slack', source: 'slack' })

  await enqueuePendingUserMessage('owner', SESSION, queued)
  const text = await lead(true)

  expect(text).toContain('from Slack')
  expect(text).not.toContain('<nuphos_unattended_run>')
})
