import assert from 'node:assert/strict'
import test from 'node:test'

Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
const { normalizeAgentError } = await import('./stall.ts')

const shimFailure =
  'The Mexerica tools could not start: the MCP bridge exited (1): Error: boom. If this computer reaches the internet through a proxy or a TLS-inspecting gateway, give the runtime HTTPS_PROXY or NODE_EXTRA_CA_CERTS.'

test('the tools-start failure is said in the app’s language on the error banner', () => {
  const localized =
    'As ferramentas da Mexerica não conseguiram iniciar. Verifique as configurações de proxy (HTTPS_PROXY) e certificado (NODE_EXTRA_CA_CERTS) do ambiente de execução e tente de novo.'

  assert.equal(normalizeAgentError(shimFailure), localized)
  assert.equal(normalizeAgentError(`${shimFailure}\ncontext=phase=run streamId=s1`), localized)
})
