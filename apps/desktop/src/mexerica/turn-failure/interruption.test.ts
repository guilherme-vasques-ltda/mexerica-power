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
    'A IA escolhida para este trabalho não foi encontrada onde ela roda. Escolha outra e tente de novo.',
  )
  assert.equal(
    interruptionText('The agent failed before it could answer.'),
    'Parou com um erro antes de responder. Tente de novo ou escolha outra IA.',
  )
  assert.equal(
    interruptionText('The turn was stopped before the agent finished.'),
    'Foi parado antes de terminar.',
  )
  assert.equal(
    interruptionText(
      'The Mexerica tools could not start: the MCP bridge exited (1): Error: boom. If this computer reaches other computers through HTTPS_PROXY, set it here or in your shell profile. For a private certificate authority, point NODE_EXTRA_CA_CERTS at its PEM file.',
    ),
    'As ferramentas do Mexerica não conseguiram iniciar. Verifique as configurações de proxy (HTTPS_PROXY) e certificado (NODE_EXTRA_CA_CERTS) da IA e tente de novo.',
  )
  assert.equal(
    interruptionText('Loading the session…'),
    'A conversa ainda está abrindo. Sua mensagem sai assim que ela estiver pronta.',
  )
  assert.equal(interruptionText('Some other runtime line'), undefined)
})

test('OpenCode that did not open gets a next step, never its own output', () => {
  const said =
    'O OpenCode não abriu. Envie sua mensagem de novo. Se continuar falhando, atualize o OpenCode no computador ou escolha outra IA para o Agente.'

  assert.equal(
    interruptionText(
      'OpenCode could not start. Send your message again. If it keeps failing, update OpenCode on the computer or choose another AI for the Bot.',
    ),
    said,
  )
  // An older server relays the program's own stack.
  assert.equal(
    interruptionText(
      '**Agent Output**\nError: Standalone server exited before reporting readiness\n    at <anonymous> (B:/~BUN/root/chunk.js:2:1020)',
    ),
    said,
  )
})
