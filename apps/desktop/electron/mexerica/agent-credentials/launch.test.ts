import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { withAgentCredentials } from './launch.ts'
import { ask, destination, FAKE, input, setup } from './fixture.ts'

import type { RuntimeProcess } from '../../main/local-runtime/controller-types.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const helperFile = path.join(here, '../../../resources/mexerica-credential.cjs')
const helper = createRequire(import.meta.url)(helperFile) as {
  main: (
    argv: string[],
    env: Record<string, string | undefined>,
    io: { stdin: PassThrough; stdout: (t: string) => void; stderr: (t: string) => void },
  ) => Promise<number>
}

function fakeProcess() {
  const starts: Record<string, unknown>[] = []
  let exit: (() => void) | undefined
  const process = {
    start: (options: unknown) => {
      starts.push(options as Record<string, unknown>)

      return Promise.resolve({} as never)
    },
    stop: () => Promise.resolve(),
    onExit: (listener: unknown) => {
      exit = listener as () => void
    },
  } as unknown as RuntimeProcess

  return { process, starts, exit: () => exit?.() }
}

const launch = (extra: Record<string, unknown> = {}) =>
  ({ provider: 'claude-code', env: {}, secretEnv: { KEEP: '1' }, ...extra }) as never

describe('credential counter at launch', () => {
  it('hands a local agent the socket and a key, nothing else of the counter', async () => {
    const { broker } = setup()
    const { process, starts } = fakeProcess()

    await withAgentCredentials(process, broker, () => '/app/helper.cjs').start(launch())
    const env = starts[0]?.secretEnv as Record<string, string>

    assert.deepEqual(Object.keys(env).sort(), [
      'KEEP',
      'MEXERICA_CREDENTIAL_HELPER',
      'MEXERICA_CREDENTIAL_KEY',
      'MEXERICA_CREDENTIAL_SOCKET',
    ])
    broker.closeAll()
  })

  it('hands a remote (Mexerica-made) machine nothing', async () => {
    const { broker } = setup()
    const { process, starts } = fakeProcess()

    await withAgentCredentials(process, broker).start(launch({ ownsMachine: true }))
    assert.deepEqual(starts[0]?.secretEnv, { KEEP: '1' })
  })

  it('shuts the socket when the agent exits, and gives each start its own key', async () => {
    const { broker } = setup()
    const { process, starts, exit } = fakeProcess()
    const wrapped = withAgentCredentials(process, broker)

    await wrapped.start(launch())
    const first = starts[0]?.secretEnv as Record<string, string>

    await wrapped.start(launch())
    const second = starts[1]?.secretEnv as Record<string, string>

    assert.notEqual(first.MEXERICA_CREDENTIAL_KEY, second.MEXERICA_CREDENTIAL_KEY)
    assert.equal(
      await ask(first.MEXERICA_CREDENTIAL_SOCKET, {
        key: first.MEXERICA_CREDENTIAL_KEY,
        op: 'list',
      }),
      null,
    )
    assert.ok(
      await ask(second.MEXERICA_CREDENTIAL_SOCKET, {
        key: second.MEXERICA_CREDENTIAL_KEY,
        op: 'list',
      }),
    )
    exit()
    assert.equal(
      await ask(second.MEXERICA_CREDENTIAL_SOCKET, {
        key: second.MEXERICA_CREDENTIAL_KEY,
        op: 'list',
      }),
      null,
    )
  })

  it('closes the socket when the agent fails to start', async () => {
    const { broker } = setup()
    const { process, starts } = fakeProcess()

    process.start = (options) => {
      starts.push(options as never)

      return Promise.reject(new Error('no'))
    }
    await assert.rejects(withAgentCredentials(process, broker).start(launch()))
    const env = starts[0]?.secretEnv as Record<string, string>

    assert.equal(
      await ask(env.MEXERICA_CREDENTIAL_SOCKET, { key: env.MEXERICA_CREDENTIAL_KEY, op: 'list' }),
      null,
    )
  })
})

describe('credential helper', () => {
  async function run(argv: string[], stdin = '') {
    const dest = await destination()
    const ctx = setup({}, dest.target)
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'mexerica-cred-helper-'))

    ctx.dirs.path = tmp
    await ctx.store.save(input())
    const grant = ctx.broker.grantAgent({ agent: 'codex' })
    const out: string[] = []
    const err: string[] = []
    const pass = new PassThrough()

    pass.end(stdin)
    const code = await helper.main(argv, grant.env, {
      stdin: pass,
      stdout: (text) => {
        out.push(text)
      },
      stderr: (text) => void err.push(text),
    })

    grant.close()
    dest.close()
    rmSync(tmp, { recursive: true, force: true })

    return { code, out: out.join(''), err: err.join(''), seen: dest.seen, argv, env: grant.env }
  }

  it('lists names and scope, never a value', async () => {
    const { code, out, argv, env } = await run(['list'])

    assert.equal(code, 0)
    assert.ok(out.includes('BILLING_API'))
    for (const text of [out, argv.join(' '), JSON.stringify(env)]) assert.ok(!text.includes(FAKE))
  })

  it('calls with a body from stdin or a file and prints the answer without the value', async () => {
    const piped = await run(['call', 'BILLING_API', 'POST', '/v1/echo', '--data', '-'], '{"a":1}')

    assert.equal(piped.code, 0)
    assert.equal(piped.seen[0]?.body, '{"a":1}')
    assert.ok(piped.err.includes('HTTP 200'))
    assert.ok(!piped.out.includes(FAKE) && !piped.err.includes(FAKE))
    const file = path.join(os.tmpdir(), `mexerica-cred-body-${String(process.pid)}.json`)

    writeFileSync(file, '{"b":2}')
    const filed = await run([
      'call',
      'BILLING_API',
      'POST',
      '/v1/echo',
      '--data',
      `@${file}`,
      '--header',
      'Accept: application/json',
    ])

    rmSync(file)
    assert.equal(filed.seen[0]?.body, '{"b":2}')
    assert.equal(filed.seen[0]?.headers.accept, 'application/json')
  })

  it('has no way to get, run or exec, and says nothing about the key on a refusal', async () => {
    for (const command of ['get', 'run', 'exec', 'raw'])
      assert.equal((await run([command, 'BILLING_API'])).code, 2)
    const refused = await run(['call', 'NOPE', 'GET', '/v1/echo'])

    assert.equal(refused.code, 2)
    assert.ok(!refused.err.includes(refused.env.MEXERICA_CREDENTIAL_KEY ?? 'x'))
    assert.ok(
      !/run|exec|get\b/u.test(
        readFileSync(helperFile, 'utf8').split('const USAGE')[1]?.split(']')[0] ?? '',
      ),
    )
  })
})
