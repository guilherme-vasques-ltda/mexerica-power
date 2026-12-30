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
