import assert from 'node:assert/strict'
import test from 'node:test'

import { example, latestScript, motionRequest, readProposal, scriptFrom } from './script.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

const fence = (body: string) => ['Revisão', '```mexerica-motion', body, '```', 'Fim'].join('\n')
const text = fence(JSON.stringify(example))

function post(id: string, type: 'agent' | 'user' = 'agent'): AgentPersistedMessage {
  const sentAt = new Date().toISOString()

  return {
    id,
    role: 'user',
    parts: [{ type: 'text', text }],
    createdAt: sentAt,
    metadata: {
      version: 1,
      sentAt,
      source: 'nuphos',
      sender: { type, id: 'bot', displayName: 'Motion' },
    },
  }
}
test('accept only bounded, displayable text and timing', () => {
  assert.deepEqual(scriptFrom(example), example)
  for (const change of [
    { versao: 'C' },
    { segundos: 3 },
    { segundos: 31 },
    { segundos: 8.1 },
    { titulo: '  ' },
    { marca: 'a\nb' },
    { final: 'x'.repeat(46) },
    { path: 'file.jpg' },
  ]) {
    assert.equal(scriptFrom({ ...example, ...change }), null)
  }
})
test('match the channel sender, including user-role Bot posts, ignoring stopped replies', () => {
  const bot = post('1')

  assert.equal(readProposal(bot, 'other', text), null)
  assert.equal(readProposal(post('1', 'user'), 'bot', text), null)
  assert.equal(readProposal({ ...bot, stoppedByUser: true }, 'bot', text), null)
  assert.equal(readProposal(bot, 'bot', fence('{broken}')), null)
  assert.equal(readProposal(bot, 'bot', text.slice(0, -6)), null)
  const item = readProposal(bot, 'bot', text)

  assert.deepEqual(item?.plan, example)
  assert.equal(text.replace(item!.block, '\n'), 'Revisão\nFim')
})
test('a chosen revision stays selected when a newer post arrives', () => {
  const history = [post('old'), post('new'), post('human', 'user')]

  assert.equal(latestScript(history, 'bot')?.id, 'new')
  assert.equal(latestScript(history, 'bot', 'old')?.id, 'old')
  assert.equal(latestScript(history, 'bot', 'missing'), null)
})
test('requests carry script fields only and ask providers for a preview', () => {
  const film = { ...example, photo: 'local.png', sound: 'local.wav' }

  for (const kind of ['filmar', 'voz', 'efeito', 'trilha', 'editar'] as const) {
    const request = motionRequest(kind, film)

    assert.equal(request.split(' ')[0], '/' + kind)
    assert.deepEqual(JSON.parse(request.slice(kind.length + 2)), {
      ...example,
      mode: kind === 'editar' ? 'mexerica-motion' : 'preview-only',
    })
  }
})
