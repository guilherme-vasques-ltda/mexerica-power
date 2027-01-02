import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { deleteAgentCredentials } from '../local-runtime/agent-credentials.ts'
import { agentHomeName, LOGIN_FILE, homeLogin } from '../local-runtime/providers.ts'
import { terminalLogins } from './terminal-login.ts'
import type { TestContext } from 'node:test'
import type { LocalRuntimeState } from '../local-runtime/controller-types.ts'
import type { LocalAgentProvider } from '../local-runtime/providers.ts'

function setup(t: TestContext, provider: LocalAgentProvider = 'codebuddy') {
  const root = mkdtempSync(path.join(tmpdir(), 'terminal-link-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const owner = path.join(root, 'owner')
  const data = path.join(root, 'data')
  const home = path.join(data, 'users', 'alice', agentHomeName(provider))
  const source = path.join(owner, LOGIN_FILE[provider]!)
  const dest = path.join(home, LOGIN_FILE[provider]!)
  const companion = path.join(path.dirname(source), 'auth.json')

  mkdirSync(path.dirname(source), { recursive: true })
  mkdirSync(home, { recursive: true })
  const value =
    provider === 'dsh' ? 'refs:\n  DEEPSEEK_API_KEY: example\n' : '{"status":"authenticated"}'

  writeFileSync(source, value)
  if (provider === 'minimax') writeFileSync(companion, 'test')
  if (provider === 'hermes')
    writeFileSync(path.join(path.dirname(source), 'config.yaml'), 'model:\n  provider: zai\n')
  const state = {
    userId: 'alice',
    agents: {
      [provider]: {
        available: true,
        adopted: false,
        cli: { installed: true, path: 'cli', loggedIn: false },
      },
    },
  } as unknown as LocalRuntimeState
  const session = { userId: 'alice', signal: new AbortController().signal }
  const service = terminalLogins()
  const preview = () => {
    service.preview(owner, data, state, session)

    return state.agents[provider].terminalOffer
  }
  const confirm = (id: unknown, adopt = async () => {}) =>
    service.confirm(provider, id, owner, data, state, session, adopt)

  return { preview, confirm, state, session, home, source, dest, value, companion }
}
for (const provider of ['codebuddy', 'dsh', 'cursor', 'grok', 'hermes', 'minimax'] as const) {
  test(provider + ' only links on confirmation, sign-out leaves the original alone', async (t) => {
    const f = setup(t, provider)
    const id = f.preview()

    assert.ok(id)
    assert.equal(id, f.preview())
    assert.equal(existsSync(f.dest), false)
    await f.confirm(id, async () => {
      assert.equal(await homeLogin(provider, f.home), true)
    })
    assert.equal(readlinkSync(f.dest), f.source)
    assert.equal(existsSync(path.join(f.home, 'settings.json')), false)
    await assert.rejects(f.confirm(id))
    deleteAgentCredentials(provider, f.home)
    assert.equal(existsSync(f.dest), false)
    assert.equal(readFileSync(f.source, 'utf8'), f.value)
    if (provider === 'minimax') {
      assert.equal(existsSync(path.join(path.dirname(f.dest), 'auth.json')), false)
      assert.equal(readFileSync(f.companion, 'utf8'), 'test')
    }
  })
}
test('a replaced file, signed-out session, different user or revoked computer invalidates the offer', async (t) => {
  for (const change of [
    (f: ReturnType<typeof setup>) => writeFileSync(f.source, 'x'.repeat(f.value.length)),
    (f: ReturnType<typeof setup>) => {
      f.session.userId = 'bob'
    },
    (f: ReturnType<typeof setup>) => {
      f.session.signal = AbortSignal.abort()
    },
    (f: ReturnType<typeof setup>) => {
      f.state.connection = 'revoked'
    },
  ]) {
    const f = setup(t)
    const id = f.preview()

    change(f)
    await assert.rejects(f.confirm(id))
    assert.equal(existsSync(f.dest), false)
  }
})
test('an existing login or a redirected directory is never overwritten', async (t) => {
  const f = setup(t)
  const id = f.preview()

  mkdirSync(path.dirname(f.dest), { recursive: true })
  writeFileSync(f.dest, 'mine')
  await assert.rejects(f.confirm(id))
  assert.equal(readFileSync(f.dest, 'utf8'), 'mine')
  const g = setup(t, 'grok')

  symlinkSync(path.dirname(g.source), path.dirname(g.dest), 'dir')
  assert.equal(g.preview(), undefined)
})
test('a failed adoption removes only its own links and cannot replay', async (t) => {
  const f = setup(t)
  const id = f.preview()

  await assert.rejects(
    f.confirm(id, async () => {
      throw new Error('test')
    }),
  )
  assert.equal(existsSync(f.dest), false)
  await assert.rejects(f.confirm(id))
  assert.equal(readFileSync(f.source, 'utf8'), f.value)
})
test('no offer for Pi, an existing agent, incomplete MiniMax or another DSH route', (t) => {
  assert.equal(setup(t, 'pi').preview(), undefined)
  const f = setup(t)

  f.state.agents.codebuddy.adopted = true
  assert.equal(f.preview(), undefined)
  const mini = setup(t, 'minimax')

  rmSync(mini.companion)
  assert.equal(mini.preview(), undefined)
  const dsh = setup(t, 'dsh')

  writeFileSync(dsh.source, 'refs:\n  OPENCODE_API_KEY: test')
  assert.equal(dsh.preview(), undefined)
})

const configs = (f: ReturnType<typeof setup>) => {
  const own = path.join(path.dirname(f.dest), 'config.yaml')

  return {
    terminal: (text: string) =>
      writeFileSync(path.join(path.dirname(f.source), 'config.yaml'), text),
    keep: (text: string) => {
      mkdirSync(path.dirname(own), { recursive: true })
      writeFileSync(own, text)
    },
    own: () => (existsSync(own) ? readFileSync(own, 'utf8') : undefined),
  }
}

test("Hermes takes the terminal's provider with its login, and keeps the rest of its own config", async (t) => {
  const f = setup(t, 'hermes')
  const config = configs(f)

  // As its installer writes it: Windows line ends, comments and empty lines inside the section.
  config.terminal(
    'model:\r\n  # Default model\r\n  default: "gpt-5.5"\r\n\r\n  provider: "openai-codex"\r\nterminal:\r\n  backend: local\r\n',
  )
  config.keep('model:\n  default: old\nmemory: {}\n')
  await f.confirm(f.preview(), async () => {
    assert.equal(await homeLogin('hermes', f.home), true)
  })
  assert.equal(config.own(), 'model:\n  default: gpt-5.5\n  provider: openai-codex\nmemory: {}\n')
})

test('a Hermes home that names a provider keeps its own', async (t) => {
  const f = setup(t, 'hermes')
  const config = configs(f)
  const kept = 'model:\n  provider: anthropic\n  default: claude\n'

  config.keep(kept)
  await f.confirm(f.preview())
  assert.equal(config.own(), kept)
})

test('a failed adoption puts the Hermes config back as it was', async (t) => {
  for (const before of [undefined, 'memory: {}\n']) {
    const f = setup(t, 'hermes')
    const config = configs(f)

    if (before !== undefined) config.keep(before)
    await assert.rejects(
      f.confirm(f.preview(), async () => {
        throw new Error('test')
      }),
    )
    assert.equal(config.own(), before)
    assert.equal(existsSync(f.dest), false)
  }
})

test('a changed provider invalidates the offer', async (t) => {
  const f = setup(t, 'hermes')
  const id = f.preview()

  configs(f).terminal('model:\n  provider: nous\n')
  await assert.rejects(f.confirm(id))
})

test('no Hermes offer without a provider, or when its section needs more than it holds', async (t) => {
  for (const settings of [
    'model:\n  default: local\n',
    'model:\n  provider: auto\n',
    'model: [\n',
    'memory: {}\n',
    ...[
      'api_key: made-up',
      'key_env: MADE_UP',
      'auth_mode: made-up',
      'default: { model: local, api_key: made-up }',
      'base_url: https://someone:made-up@models.example/v1',
      'api_base: https://models.example/v1?key=made-up',
      'base_url: models.example',
    ].map((line) => `model:\n  provider: custom\n  ${line}\n`),
  ]) {
    const f = setup(t, 'hermes')

    configs(f).terminal(settings)
    assert.equal(f.preview(), undefined, settings)
  }
  const plain = setup(t, 'hermes')
  const section =
    'model:\n  provider: custom\n  name: local\n  api_base: http://localhost:8000/v1\n  context_length: 32000\n'

  configs(plain).terminal(section)
  await plain.confirm(plain.preview())
  assert.equal(configs(plain).own(), section)
  // Hermes finds an OpenRouter credential by itself.
  const router = setup(t, 'hermes')

  configs(router).terminal('memory: {}\n')
  writeFileSync(router.source, '{"credential_pool":{"openrouter":[{"made":"up"}]}}')
  await router.confirm(router.preview(), async () => {
    assert.equal(await homeLogin('hermes', router.home), true)
  })
  assert.equal(configs(router).own(), undefined)
})

test('a Hermes login alone is not a sign-in', async (t) => {
  const { home, dest } = setup(t, 'hermes')
  const config = path.join(path.dirname(dest), 'config.yaml')

  mkdirSync(path.dirname(dest), { recursive: true })
  writeFileSync(dest, '{"made":"up"}')
  for (const [text, signedIn] of [
    ['', false],
    ['model:\n  provider: null\n', false],
    ['model:\n  extra:\n    provider: zai\n', false],
    ['model:\n  default: claude\n  provider: anthropic # chosen here\n', true],
  ] as const) {
    writeFileSync(config, text)
    assert.equal(await homeLogin('hermes', home), signedIn, text)
  }
})
