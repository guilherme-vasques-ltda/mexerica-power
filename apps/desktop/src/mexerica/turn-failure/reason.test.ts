import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

// The locale is read once at load, so pick Portuguese before the first import.
Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
const { failureReason, failureText, runtimeFailureReason } = await import('./reason.ts')
const { loadAllLocalesForTest } = await import('../../i18n/loadAllLocalesForTest.ts')

const failed = (message: string) => ({
  state: 'idle' as const,
  schemaVersion: 2,
  phase: 'failed',
  label: 'Request failed',
  lastOutcome: { error: { code: -32603, message } },
})

test('each known error is told apart by what the provider or the runtime said', () => {
  const cases: [string, string][] = [
    ['404 No endpoints found that support tool use. Try disabling "bash".', 'tools'],
    ['400 this model does not support tools', 'tools'],
    ['This model does not support chat. Choose another model.', 'chat_model_incompatible'],
    ['Internal error: Could not validate the effective OpenCode configuration.', 'opencode_config'],
    [
      'Internal error: No model chosen: connect an AI or choose a model for this Bot before the first message.',
      'no_model',
    ],
    ['401 Unauthorized', 'auth'],
    ['403 Forbidden: invalid api key', 'auth'],
    ['429 Too Many Requests', 'usage'],
    ["Internal error: You've hit your usage limit", 'usage'],
    ['Internal error: Credit balance is too low', 'usage'],
    [
      "Internal error: Prompt tokens limit exceeded: 42000 > 12000. To increase, visit https://openrouter.ai/workspaces/example-workspace/keys/0123456789abcdef and adjust the key's total limit",
      'usage',
    ],
    ['The agent did not respond in time.', 'timeout'],
    ['Request timed out', 'timeout'],
    ['runtime_offline', 'offline'],
    ['Internal error', 'unknown'],
    ['', 'unknown'],
  ]

  for (const [text, reason] of cases) assert.equal(failureReason(text), reason, text)
})

test("the server's own classification wins over the words", () => {
  assert.equal(
    failureReason('The agent failed before it could answer.', { cause: 'offline' }),
    'offline',
  )
  assert.equal(failureReason('whatever', { cause: 'usage_limit' }), 'usage')
  assert.equal(failureReason('whatever', { cause: 'auth' }), 'auth')
  assert.equal(failureReason('The turn ended.', { reason: 'timeout' }), 'timeout')
  // A CLI that would not start keeps the server's line: it names the repair.
  assert.equal(
    failureReason("This runtime couldn't start on its computer.", { cause: 'cli' }),
    'unknown',
  )
})

test('the reason is said in the language of the app, in plain words', () => {
  assert.equal(failureText('tools'), 'Este modelo não aceita ferramentas. Escolha outro modelo.')
  assert.equal(
    failureText('chat_model_incompatible'),
    'Este modelo não serve para conversar. Escolha outro modelo.',
  )
  assert.equal(failureText('offline'), 'O computador do Agente está desligado ou sem conexão.')
  assert.equal(failureText('unknown'), 'Não foi possível responder à mensagem. Tente de novo.')
})

test('every language says every reason, and none shows a raw error', () => {
  const reasons = [
    'tools',
    'offline',
    'auth',
    'usage',
    'timeout',
    'opencode_config',
    'no_model',
    'chat_model_incompatible',
    'project_plugins',
    'memory',
    'unknown',
  ] as const
  const source = readFileSync(join(import.meta.dirname, 'reason.ts'), 'utf8')
  const keys = [...source.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2])

  assert.equal(keys.length, reasons.length)
  for (const [code, messages] of Object.entries(loadAllLocalesForTest()))
    for (const key of keys) {
      assert.ok(messages[key], `${code}: ${key}`)
      assert.notEqual(messages[key], key, `${code}: ${key}`)
      assert.doesNotMatch(messages[key], /mcp__|Request failed|JSON-RPC/)
    }
  for (const reason of reasons) assert.doesNotMatch(failureText(reason), /^(This|The) /)
})

test('the alert of a Bot reads its reason from the run', () => {
  assert.equal(runtimeFailureReason(undefined), undefined)
  assert.equal(runtimeFailureReason({ state: 'idle', schemaVersion: 2, phase: 'idle' }), undefined)
  assert.equal(
    runtimeFailureReason({ state: 'active', schemaVersion: 2, phase: 'working' }),
    undefined,
  )
  assert.equal(runtimeFailureReason({ state: 'disconnected' }), 'offline')
  assert.equal(
    runtimeFailureReason(failed('Could not validate the effective OpenCode configuration.')),
    'opencode_config',
  )
  assert.equal(
    runtimeFailureReason(failed('404 No endpoints found that support tool use')),
    'tools',
  )
  assert.equal(runtimeFailureReason(failed('boom')), 'unknown')
  assert.equal(
    runtimeFailureReason({ state: 'idle', schemaVersion: 2, phase: 'stopped' }),
    'unknown',
  )
})
