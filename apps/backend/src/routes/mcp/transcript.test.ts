import { expect, test } from 'bun:test'

import { uiMessagesToTranscript } from '@/routes/agent/transcript'

import { persistedMessageToUiMessage } from './transcript'

import type { UIMessage } from 'ai'

const todos = [{ content: 'Ler o contrato', status: 'completed' }]
const part = (toolCallId: string) => ({
  type: 'tool-TodoWrite',
  toolCallId,
  state: 'output-available',
  input: { todos },
})

test('history replayed from storage drops a reported plan and keeps a legitimate TodoWrite', () => {
  const message = persistedMessageToUiMessage({
    messageId: 'm1',
    role: 'assistant',
    parts: [part('acp-plan-1'), part('toolu-1'), { type: 'text', text: 'Pronto' }],
  })

  expect(message!.parts as unknown[]).toEqual([part('toolu-1'), { type: 'text', text: 'Pronto' }])
})

test('the shape the transcript writer stores is dropped before it is converted back to a tool', () => {
  const [stored] = uiMessagesToTranscript([
    {
      id: 'a1',
      role: 'assistant',
      parts: [part('acp-plan-1'), part('toolu-1'), { type: 'text', text: 'Pronto' }],
    } as unknown as UIMessage,
  ])

  expect(stored!.parts[0]).toMatchObject({ type: 'tool', toolCallId: 'acp-plan-1' })
  const message = persistedMessageToUiMessage({
    messageId: 'm1',
    role: 'assistant',
    parts: stored!.parts,
  })

  expect(message!.parts as unknown[]).toEqual([part('toolu-1'), { type: 'text', text: 'Pronto' }])
})
