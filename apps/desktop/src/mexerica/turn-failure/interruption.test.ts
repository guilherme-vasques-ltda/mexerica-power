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
  assert.match(
    interruptionText(
      'This computer cannot hold changes until you approve the plan. Update Mexerica on it, or send the request without seeing the plan first.',
    ) ?? '',
    /Atualize o Mexerica/,
  )
  assert.match(
    interruptionText(
      'OpenCode 1 does not open this project in Mexerica, because the project has its own plugins. Move this computer to OpenCode 2 and send your message again, or choose another AI for the Agent.',
    ) ?? '',
    /Passe este computador para o OpenCode 2/,
  )
  assert.equal(
    interruptionText(
      'The model sent 5 empty replies in a row. Try again, or switch to another model.',
    ),
    'O modelo só mandou respostas vazias. Tente de novo ou escolha outro modelo.',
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

test('a failure the person can fix says how, never the server’s English', () => {
  assert.equal(
    interruptionText(
      "This computer couldn't reach the model provider's API. Check its network, proxy or VPN, then resend your message.",
    ),
    'Este computador não conseguiu falar com o provedor do modelo. Confira a internet, o proxy ou a VPN dele e envie sua mensagem de novo.',
  )
  assert.match(
    interruptionText(
      'This conversation is too long for the model. Start a new Task, or switch to a model with a larger context.',
    ) ?? '',
    /Comece uma nova/u,
  )
  assert.match(
    interruptionText(
      'This conversation is too long for the model. Your next message continues from its recent history. If this happens again, send a shorter message or switch to a model with a larger context.',
    ) ?? '',
    /Sua próxima mensagem continua/u,
  )
  assert.match(
    interruptionText(
      "This model isn't available through the agent's current API endpoint or key. Pick another model, or check the endpoint's model list.",
    ) ?? '',
    /Escolha outro modelo/u,
  )
})

test('an outdated app names its computer and how to update it', () => {
  const failed = 'The agent failed before it could answer. Nuphos Desktop on '

  assert.match(
    interruptionText(
      `${failed}Mac da Ana is out of date. The downloaded update is ready. Quit Nuphos fully (⌘Q on a Mac) and reopen it to install it. If it doesn't close, quit it again.`,
    ) ?? '',
    /Mac da Ana está desatualizado.*Feche o .* por completo nele/u,
  )
  assert.match(
    interruptionText(
      `${failed}Mac da Ana is out of date. Open Settings → Updates to get the update, then quit Nuphos fully (⌘Q on a Mac) and reopen it. If it doesn't close, quit it again.`,
    ) ?? '',
    /deixe a atualização baixar/u,
  )
  assert.match(
    interruptionText(
      `**Agent Output** fail.\n\nNuphos on this computer is out of date. Update it there, then try again.`,
    ) ?? '',
    /Atualize nele/u,
  )
})
