import { expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'
import { replyFailureReason } from '@/mexerica/reply-failure/reason'
import { agentStreamErrorFrame } from '@/routes/agent/errors'

import { OpenAbRpcError } from './openab-acp-errors'
import { plainTurnFailure } from './plain-failure'
import { applyPendingSessionConfig } from './own-session-config'
import { classifyPreviewInterruption } from './preview-transcript'
import { promptFailure } from './prompt-failure'
import { runtimeFailed } from './runtime-fallback'

const session = { conversationId: 'chat', teamId: 'team', openabSessionId: 'session' }
const sentence = 'This model does not support chat. Choose another model.'

test('a chat-incompatible model is a terminal choice error, not a reason to switch models', async () => {
  const error = await promptFailure(new OpenAbRpcError(sentence, -32003), session)

  expect(error).toBeInstanceOf(AppError)
  expect(agentStreamErrorFrame(error, undefined)).toMatchObject({
    errorCode: 'chat_model_incompatible',
    errorText: sentence,
  })
  expect(classifyPreviewInterruption(error, false).message).toBe(sentence)
  expect(replyFailureReason(error)).toBe('chat_model_incompatible')
  expect(runtimeFailed(error)).toBe(false)
})

test('older hosts and different refusal wording keep their existing behavior', async () => {
  for (const error of [
    new OpenAbRpcError('The AI is unavailable.', -32003),
    new OpenAbRpcError(sentence, -32603),
    new OpenAbRpcError(`${sentence} Extra detail.`, -32003),
  ]) {
    expect(await promptFailure(error, session)).toBe(error)
    expect(plainTurnFailure(error)).toBeUndefined()
  }
})

test('a saved model change missing from the menu is not replaced by the previous model', async () => {
  const pendingSessionConfig = { model: 'specialist' }
  const attachment = {
    openabSessionId: session.openabSessionId,
    runtimeUrl: 'https://example.invalid',
    pendingSessionConfig,
  }
  const writes: string[][] = []
  const client = {
    getSessionConfigOptions: async () => ({
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          type: 'select',
          currentValue: 'text',
          options: [{ value: 'text', name: 'Text' }],
        },
      ],
    }),
    setSessionConfigOption: async (...args: string[]) => {
      writes.push(args)
      throw new OpenAbRpcError(sentence, -32003)
    },
  }

  await expect(
    applyPendingSessionConfig(
      client,
      session.conversationId,
      session.teamId,
      attachment,
      { actorId: 'person', via: 'update_thread' },
      true,
    ),
  ).rejects.toMatchObject({ code: 'chat_model_incompatible', message: sentence })
  expect(writes).toEqual([[session.openabSessionId, 'model', 'specialist']])
  expect(attachment.pendingSessionConfig).toEqual({ model: 'specialist' })
})
