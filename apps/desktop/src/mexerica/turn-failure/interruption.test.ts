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
  assert.equal(
    interruptionText('The turn was stopped before the agent finished.'),
    'Foi parado antes de terminar.',
  )
  assert.equal(
    interruptionText(
      'The Mexerica tools could not start: the MCP bridge exited (1): Error: boom. If this computer reaches other computers through HTTPS_PROXY, set it here or in your shell profile. For a private certificate authority, point NODE_EXTRA_CA_CERTS at its PEM file.',
    ),
    'As ferramentas da Mexerica não conseguiram iniciar. Verifique as configurações de proxy (HTTPS_PROXY) e certificado (NODE_EXTRA_CA_CERTS) do ambiente de execução e tente de novo.',
  )
  assert.equal(
    interruptionText('Loading the session…'),
    'A sessão ainda está abrindo. A mensagem espera e sai em seguida.',
  )
  assert.equal(interruptionText('Some other runtime line'), undefined)
})
