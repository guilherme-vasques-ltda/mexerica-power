import { expect, spyOn, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import {
  installQueuedTurnStarter,
  queuedTurnSettled,
  retryQueuedTurn,
  sessionReleased,
} from '@/lib/agent/session-released'
import { attachmentPrompt } from '@/lib/claude-code-preview/openab-acp-lifecycle'
import { promptMeta } from '@/lib/claude-code-preview/openab-acp-session'
import { runtimeAttachments } from '@/lib/claude-code-preview/runtime-attachments'
import * as transfers from '@/lib/file-transfer/service'

import { relayResponsesAttachments, responsesAttachmentMeta } from './responses-attachments'

test('releasing a media turn starts the queued normal attachment and retries it without the receipt', async () => {
  const userId = 'owner'
  const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
  const sessionId = randomUUID()
  const groupId = randomUUID()
  const text = 'Open the ordinary file'
  const intent = { version: 1 as const, receipt: randomUUID(), turnId: randomUUID() }
  const part = { type: 'transfer-upload', groupId, status: 'ready' }
  const pending = {
    ...buildPendingUserMessage({ renderedText: text, source: 'app', actorUserId: userId }),
    chat: {
      streamId: randomUUID(),
      locale: 'en',
      localTools: false,
      message: {
        id: randomUUID(),
        role: 'user' as const,
        parts: [{ type: 'data-attachment' as const, data: part }],
      },
    },
  }
  const before = config.redis.enabled
  const attempts: boolean[] = []
  const completed = Promise.withResolvers<void>()
  const resolve = spyOn(transfers, 'resolveDownloads').mockResolvedValue({
    files: [
      {
        fileName: 'normal.txt',
        downloadUrl: 'https://example.invalid/file',
        size: 3,
        status: 'ready',
      },
    ],
  } as Awaited<ReturnType<typeof transfers.resolveDownloads>>)

  config.redis.enabled = false
  installQueuedTurnStarter(async (owner, chat, released) => {
    if (owner !== userId || chat !== sessionId) return startQueuedTurn(owner, chat, released)
    try {
      const [head] = await listPendingUserMessages(owner, chat)

      expect(head?.id).toBe(pending.id)
      expect(
        await runtimeAttachments(head?.chat?.message.parts ?? [], { teamId, userId, sessionId }),
      ).toEqual([{ name: 'normal.txt', url: 'https://example.invalid/file', size: 3 }])
      const meta = promptMeta(false, { mcpServers: [], runtime: { provider: 'codex' } })
      const file = {
        type: 'resource_link',
        name: 'normal.txt',
        uri: 'file:///synthetic/normal.txt',
      } as const
      const prompt = attachmentPrompt(chat, text, [file], meta)

      expect(JSON.stringify(prompt)).not.toContain(intent.receipt)
      expect(prompt.prompt).toEqual([file, { type: 'text', text }])
      attempts.push(released)
      if (attempts.length === 1) retryQueuedTurn(owner, chat)
      else completed.resolve()
    } catch (error) {
      completed.reject(error)
    }
  })

  try {
    await enqueuePendingUserMessage(userId, sessionId, pending)
    await relayResponsesAttachments(
      intent,
      () => {},
      async () => {
        expect(
          promptMeta(false, { mcpServers: [], runtime: { provider: 'mexerica-engine' } }),
        ).toMatchObject({ _meta: { [responsesAttachmentMeta]: intent } })
        await Promise.resolve().then(() => sessionReleased(userId, sessionId))
      },
    )
    await completed.promise
    expect(attempts).toEqual([true, false])
    expect(resolve).toHaveBeenCalledTimes(2)
  } finally {
    installQueuedTurnStarter(startQueuedTurn)
    await clearPendingUserMessages(userId, sessionId)
    queuedTurnSettled(userId, sessionId)
    config.redis.enabled = before
    resolve.mockRestore()
  }
}, 6500)
