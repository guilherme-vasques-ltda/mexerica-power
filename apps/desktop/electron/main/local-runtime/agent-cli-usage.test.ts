// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, test } from 'node:test'

import { readAgentUsage } from './agent-cli-usage.ts'

type FetchInput = string | URL | Request

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

function homeWith(file: string, contents: unknown): string {
  const home = mkdtempSync(path.join(os.tmpdir(), 'usage-'))

  mkdirSync(path.join(home, path.dirname(file)), { recursive: true })
  writeFileSync(path.join(home, file), JSON.stringify(contents))

  return home
}

function stubFetch(
  handler: (url: string, headers: Record<string, string>, init?: RequestInit) => Response,
) {
  globalThis.fetch = ((input: FetchInput, init?: RequestInit) =>
    Promise.resolve(
      handler(String(input), (init?.headers ?? {}) as Record<string, string>, init),
    )) as typeof fetch
}

test('reads Anthropic usage by GET without a prompt, using the signed-in account', async () => {
  const home = homeWith('.claude/.credentials.json', {
    claudeAiOauth: { accessToken: 'sk-ant-oat-local' },
  })
  const seen: object[] = []

  stubFetch((url, headers, init) => {
    seen.push({
      url,
      auth: headers.authorization,
      beta: headers['anthropic-beta'],
      method: init?.method ?? 'GET',
      body: init?.body,
      redirect: init?.redirect,
    })

    return Response.json({ seven_day: { utilization: 12, resets_at: null } })
  })
  try {
    assert.deepEqual(await readAgentUsage('claude-code', { HOME: home }), {
      seven_day: { utilization: 12, resets_at: null },
    })
    assert.deepEqual(seen, [
      {
        url: 'https://api.anthropic.com/api/oauth/usage',
        auth: 'Bearer sk-ant-oat-local',
        beta: 'oauth-2025-04-20',
        method: 'GET',
        body: undefined,
        redirect: 'error',
      },
    ])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('sends the ChatGPT account id when Codex recorded one', async () => {
  const home = homeWith('.codex/auth.json', {
    tokens: { access_token: 'chatgpt-local', account_id: 'acct_1' },
  })
  let account: string | undefined

  stubFetch((url, headers) => {
    account = headers['chatgpt-account-id']
    assert.equal(url, 'https://chatgpt.com/backend-api/wham/usage')

    return Response.json({ plan_type: 'plus' })
  })
  try {
    assert.deepEqual(await readAgentUsage('codex', { HOME: home }), { plan_type: 'plus' })
    assert.equal(account, 'acct_1')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('binds a successful Codex reading to the access token used for that request', async () => {
  const user = { chatgpt_account_id: 'workspace', chatgpt_user_id: 'user' }
  const claims = Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': user })).toString(
    'base64url',
  )
  const token = `token.${claims}.fixture`
  const good = homeWith('.codex/auth.json', {
    tokens: { access_token: token, account_id: 'workspace' },
  })
  const mismatch = homeWith('.codex/auth.json', {
    tokens: { access_token: token, account_id: 'different' },
  })
  const keys: string[] = []

  stubFetch(() => Response.json({ plan_type: 'plus' }))
  try {
    await readAgentUsage('codex', { HOME: good }, (key) => keys.push(key))
    await readAgentUsage('codex', { HOME: mismatch }, (key) => keys.push(key))
    assert.equal(keys.length, 1)
    assert.match(keys[0]!, /^[0-9a-f]{20}$/u)
  } finally {
    rmSync(good, { recursive: true, force: true })
    rmSync(mismatch, { recursive: true, force: true })
  }
})

test('no credential, a refusal, or an unreachable provider all report nothing', async () => {
  const empty = mkdtempSync(path.join(os.tmpdir(), 'usage-'))
  const requests: string[] = []

  stubFetch((url) => {
    requests.push(url)
    throw new Error('the provider must not be asked without a credential')
  })
  try {
    assert.equal(await readAgentUsage('claude-code', { HOME: empty }), undefined)
    assert.equal(await readAgentUsage('codex', { HOME: empty }), undefined)
    assert.equal(requests.length, 0)
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }

  const home = homeWith('.claude/.credentials.json', { claudeAiOauth: { accessToken: 'x' } })

  try {
    for (const answer of [
      () => Response.redirect('https://api.anthropic.com/v1/messages', 307),
      () => new Response(null, { status: 401 }),
      () => new Response(null, { status: 403 }),
      () => new Response(null, { status: 429 }),
      () => new Response(null, { status: 503 }),
      () => new Response('not JSON'),
      () => {
        throw new Error('offline')
      },
    ]) {
      requests.length = 0
      stubFetch((url, _headers, init) => {
        requests.push(`${init?.method ?? 'GET'} ${url}`)

        return answer()
      })
      assert.equal(await readAgentUsage('claude-code', { HOME: home }), undefined)
      assert.deepEqual(requests, ['GET https://api.anthropic.com/api/oauth/usage'])
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('an explicit config directory wins over the home default', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'usage-'))
  const elsewhere = homeWith('cfg/.credentials.json', { claudeAiOauth: { accessToken: 'moved' } })
  let auth: string | undefined

  stubFetch((_url, headers) => {
    auth = headers.authorization

    return Response.json({})
  })
  try {
    await readAgentUsage('claude-code', {
      HOME: home,
      CLAUDE_CONFIG_DIR: path.join(elsewhere, 'cfg'),
    })
    assert.equal(auth, 'Bearer moved')
  } finally {
    rmSync(home, { recursive: true, force: true })
    rmSync(elsewhere, { recursive: true, force: true })
  }
})

test('asks Cursor with the CLI sign-in and reports its body', async () => {
  const file = '.config/cursor/auth.json'
  const home = homeWith(process.platform === 'darwin' ? '.cursor/auth.json' : file, {
    accessToken: 'cursor-local',
  })
  let seen: { url?: string; headers?: Record<string, string> } = {}

  globalThis.fetch = ((input: FetchInput, init?: RequestInit) => {
    seen = { url: String(input), headers: init?.headers as Record<string, string> }
    assert.equal(init?.method, 'POST')

    return Promise.resolve(Response.json({ planUsage: { totalPercentUsed: 41.5 } }))
  }) as typeof fetch
  try {
    assert.deepEqual(await readAgentUsage('cursor', { HOME: home }), {
      planUsage: { totalPercentUsed: 41.5 },
    })
    assert.equal(
      seen.url,
      'https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage',
    )
    assert.equal(seen.headers?.authorization, 'Bearer cursor-local')
    assert.equal(seen.headers?.['connect-protocol-version'], '1')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

const CODEBUDDY_FILE = `${process.platform === 'darwin' ? 'Library/Application Support' : '.local/share'}/CodeBuddyExtension/Data/Public/auth/Tencent-Cloud.coding-copilot.info`

const codebuddySignIn = (domain: string) =>
  homeWith(CODEBUDDY_FILE, { auth: { accessToken: 'cb-local', domain }, account: { uid: 'u1' } })

test('asks CodeBuddy on the site its sign-in names, and nowhere else', async () => {
  const home = codebuddySignIn('www.codebuddy.ai')
  const evil = codebuddySignIn('codebuddy.ai.evil.example')
  let seen: { url?: string; headers?: Record<string, string> } = {}

  globalThis.fetch = ((input: FetchInput, init?: RequestInit) => {
    seen = { url: String(input), headers: init?.headers as Record<string, string> }

    return Promise.resolve(Response.json({ code: 0, data: { Packages: [] } }))
  }) as typeof fetch
  try {
    assert.deepEqual(await readAgentUsage('codebuddy', { HOME: home }), {
      code: 0,
      data: { Packages: [] },
    })
    assert.equal(seen.url, 'https://www.codebuddy.ai/billing/meter/get-user-resource-summary')
    assert.equal(seen.headers?.authorization, 'Bearer cb-local')
    assert.equal(seen.headers?.['x-user-id'], 'u1')
    seen = {}
    assert.equal(await readAgentUsage('codebuddy', { HOME: evil }), undefined)
    assert.equal(seen.url, undefined)
  } finally {
    rmSync(home, { recursive: true, force: true })
    rmSync(evil, { recursive: true, force: true })
  }
})

/** A Grok that answers ACP the way the real one does, from the HOME it runs in. */
function fakeGrok(answer: string): { dir: string; bin: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'usage-grok-'))
  const bin = path.join(dir, 'grok')

  writeFileSync(
    bin,
    `#!${process.execPath}
const rl = require('node:readline').createInterface({ input: process.stdin })
const say = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'initialize') say({ id: m.id, result: { protocolVersion: 1 } })
  if (m.method === '_x.ai/billing') say({ id: m.id, ...${answer} })
})
`,
    { mode: 0o755 },
  )

  return { dir, bin }
}

test("asks Grok for its billing over ACP, in the agent's own home", async () => {
  const { dir, bin } = fakeGrok(
    "{ result: { config: { currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY' } }, home: process.env.HOME, autoupdate: process.env.GROK_DISABLE_AUTOUPDATER } }",
  )

  try {
    assert.deepEqual(await readAgentUsage('grok', { HOME: dir, NUPHOS_AGENT_EXECUTABLE: bin }), {
      config: { currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY' } },
      home: dir,
      autoupdate: '1',
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a Grok that is signed out or missing reports nothing', async () => {
  const { dir, bin } = fakeGrok("{ error: { code: -32000, message: 'Authentication required' } }")

  try {
    assert.equal(
      await readAgentUsage('grok', { HOME: dir, NUPHOS_AGENT_EXECUTABLE: bin }),
      undefined,
    )
    assert.equal(
      await readAgentUsage('grok', {
        HOME: dir,
        NUPHOS_AGENT_EXECUTABLE: path.join(dir, 'missing'),
      }),
      undefined,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/** An agy whose `/usage` prints `answer`, from the arguments it was asked with. Its `-p /usage`
 *  opens the browser, which it records in `opened`; signed out, `usage` fails. */
function fakeAgy(answer: string, signedIn = true): { dir: string; bin: string; opened: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'usage-agy-'))
  const bin = path.join(dir, 'agy')
  const opened = path.join(dir, 'opened')

  writeFileSync(
    bin,
    `#!${process.execPath}
const args = process.argv.slice(2).join(' ')
if (args === '-p /usage --output-format json') {
  require('node:fs').writeFileSync(${JSON.stringify(opened)}, 'browser')
  process.exit(${signedIn ? 0 : 1})
}
if (args !== 'usage --json') process.exit(2)
if (!${signedIn}) process.exit(1)
process.stdout.write(${JSON.stringify(answer)})
`,
    { mode: 0o755 },
  )

  return { dir, bin, opened }
}

test('asks Antigravity for its own /usage', async () => {
  const { dir, bin } = fakeAgy('{"status":"SUCCESS","command":{"data":{"groups":[]}}}')

  try {
    assert.deepEqual(
      await readAgentUsage('antigravity', { HOME: dir, NUPHOS_AGENT_EXECUTABLE: bin }),
      { status: 'SUCCESS', command: { data: { groups: [] } } },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an Antigravity that is signed out or missing reports nothing, and never opens a browser', async () => {
  const { dir, bin, opened } = fakeAgy('{"status":"SUCCESS"}', false)

  try {
    assert.equal(
      await readAgentUsage('antigravity', { HOME: dir, NUPHOS_AGENT_EXECUTABLE: bin }),
      undefined,
    )
    assert.equal(existsSync(opened), false)
    assert.equal(
      await readAgentUsage('antigravity', {
        HOME: dir,
        NUPHOS_AGENT_EXECUTABLE: path.join(dir, 'missing'),
      }),
      undefined,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an active one-year token has no usage read and never uses another login', async () => {
  const home = homeWith('.claude/.credentials.json', {
    claudeAiOauth: { accessToken: 'test-account' },
  })
  const tokenFile = path.join(home, '.claude', '.nuphos-oauth-token.json')
  const writeToken = (expiresAt: number) =>
    writeFileSync(
      tokenFile,
      JSON.stringify({ token: 'test-setup', expiresAt: new Date(expiresAt).toISOString() }),
    )
  const requests: string[] = []

  stubFetch((url, headers, init) => {
    requests.push(`${init?.method ?? 'GET'} ${url} ${headers.authorization}`)

    return Response.json({ seven_day: { utilization: 12 } })
  })
  try {
    writeToken(Date.now() + 86_400_000)
    assert.deepEqual(await readAgentUsage('claude-code', { HOME: home }), {
      usageUnavailable: 'unsupported-credential',
    })
    assert.deepEqual(requests, [])

    writeToken(Date.now() - 1000)
    assert.deepEqual(await readAgentUsage('claude-code', { HOME: home }), {
      seven_day: { utilization: 12 },
    })
    assert.deepEqual(requests, [
      'GET https://api.anthropic.com/api/oauth/usage Bearer test-account',
    ])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('an API-key connection cannot read quota from a leftover Claude account login', async () => {
  const home = homeWith('.claude/.credentials.json', {
    claudeAiOauth: { accessToken: 'test-account' },
  })
  const requests: string[] = []

  stubFetch((url) => {
    requests.push(url)

    return Response.json({ seven_day: { utilization: 12 } })
  })
  try {
    writeFileSync(
      path.join(home, '.claude', 'settings.json'),
      JSON.stringify({ env: { ANTHROPIC_API_KEY: 'test-api-key' } }),
    )
    assert.deepEqual(await readAgentUsage('claude-code', { HOME: home }), {
      usageUnavailable: 'unsupported-credential',
    })
    assert.deepEqual(requests, [])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("reads Hermes's own usage windows and reports nothing when it fails", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'usage-hermes-'))
  const bin = path.join(dir, 'hermes')
  const script = (body: string) =>
    writeFileSync(bin, `#!${process.execPath}\n${body}\n`, { mode: 0o755 })

  try {
    script(
      "console.log(JSON.stringify({ args: process.argv.slice(2), windows: [{ label: 'Weekly', used_percent: 12, resets_at: null }] }))",
    )
    assert.deepEqual(await readAgentUsage('hermes', { HOME: dir, NUPHOS_AGENT_EXECUTABLE: bin }), {
      args: ['usage', '--json'],
      windows: [{ label: 'Weekly', used_percent: 12, resets_at: null }],
    })
    script('process.exit(1)')
    assert.equal(
      await readAgentUsage('hermes', { HOME: dir, NUPHOS_AGENT_EXECUTABLE: bin }),
      undefined,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('reads DeepSeek Harness usage on an OpenCode Go key only', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'usage-dsh-'))
  const seen: { url?: string; auth?: string } = {}

  mkdirSync(path.join(home, '.dsh'))
  stubFetch((url, headers) => {
    seen.url = url
    seen.auth = headers.authorization

    return Response.json({
      usage: {
        rolling: { percent: 40, resetsAt: '2026-12-04T18:00:00Z' },
        weekly: { percent: 7 },
      },
    })
  })
  try {
    writeFileSync(
      path.join(home, '.dsh', '.credentials.yaml'),
      'version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk-d\n',
    )
    assert.equal(await readAgentUsage('dsh', { HOME: home }), undefined)
    assert.equal(seen.url, undefined)

    writeFileSync(
      path.join(home, '.dsh', '.credentials.yaml'),
      'version: 1\nrefs:\n  OPENCODE_API_KEY: "oc-key"\n',
    )
    assert.deepEqual(await readAgentUsage('dsh', { HOME: home }), {
      usage: {
        rolling: { percent: 40, resetsAt: '2026-12-04T18:00:00Z' },
        weekly: { percent: 7 },
      },
    })
    assert.equal(seen.url, 'https://opencode.ai/zen/go/v1/usage')
    assert.equal(seen.auth, 'Bearer oc-key')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("reads Pi's usage from the subscription its default provider is signed in to", async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'usage-pi-'))
  const dir = path.join(home, '.pi', 'agent')
  const seen: { url?: string; account?: string } = {}
  const sign = (settings: unknown, auth: unknown) => {
    writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings))
    writeFileSync(path.join(dir, 'auth.json'), JSON.stringify(auth))
  }

  mkdirSync(dir, { recursive: true })
  stubFetch((url, headers) => {
    seen.url = url
    seen.account = headers['chatgpt-account-id']

    return Response.json({ plan_type: 'plus' })
  })
  try {
    sign(
      { defaultProvider: 'openai-codex' },
      { 'openai-codex': { type: 'oauth', access: 'tok', accountId: 'acct' } },
    )
    assert.deepEqual(await readAgentUsage('pi', { HOME: home }), {
      via: 'openai-codex',
      usage: { plan_type: 'plus' },
    })
    assert.equal(seen.url, 'https://chatgpt.com/backend-api/wham/usage')
    assert.equal(seen.account, 'acct')

    sign({ defaultProvider: 'anthropic' }, { anthropic: { type: 'oauth', access: 'tok' } })
    assert.equal((await readAgentUsage('pi', { HOME: home })) !== undefined, true)
    assert.equal(seen.url, 'https://api.anthropic.com/api/oauth/usage')

    seen.url = undefined
    sign({ defaultProvider: 'openai' }, { openai: { type: 'api_key', key: 'sk' } })
    assert.equal(await readAgentUsage('pi', { HOME: home }), undefined)
    assert.equal(seen.url, undefined)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
