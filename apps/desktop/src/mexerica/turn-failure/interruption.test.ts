import assert from 'node:assert/strict'
import test from 'node:test'

Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
const { interruptionText } = await import('./interruption.ts')

test('the server’s lines for a turn without an answer are said in the app’s language', () => {
  assert.equal(
    interruptionText('AgentNotFound: Agent Not Found'),
    'O ambiente escolhido para esta tarefa não foi encontrado onde ela roda. Escolha outro e tente de novo.',
  )
  assert.equal(
    interruptionText('The agent failed before it could answer.'),
    'Parou com um erro antes de responder. Tente de novo ou escolha outro ambiente.',
  )
  assert.equal(interruptionText('Some other runtime line'), undefined)
})
