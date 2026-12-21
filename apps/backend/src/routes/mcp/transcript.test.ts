import { expect, test } from 'bun:test'

import { persistedMessageToUiMessage } from './transcript'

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
