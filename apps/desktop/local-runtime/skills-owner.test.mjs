// Teams that use the same computer or container share one workspace, so one team's skills
// are on disk when another team's session starts. Both runtimes' real syncs run here
// against a small server; the container's needs Linux.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'

import { nuphosSyncRuntimeSkills } from '../../runtime/image/runtime-defaults.mjs'
import { nuphosLocalSyncSkills } from './skills-sync.mjs'

// The adapter inlines these beside the sync, which calls them by name.
Object.assign(globalThis, await import('./skills-plugin.mjs'), await import('./skills-reload.mjs'))

const file = (path, text) => ({
  path,
  contentBase64: Buffer.from(text).toString('base64'),
  executable: path.includes('/scripts/'),
})
const SHARED = [file('shared/SKILL.md', '# Shared'), file('shared/scripts/run.sh', '#!/bin/sh\n')]
const RUNTIMES = process.platform === 'linux' ? ['container', 'desktop'] : ['desktop']
// Today's backend starts the revision with its scan policy; earlier ones hashed the files alone.
const REVISIONS = { 'with the policy': '2\0', 'of the files alone': '' }

/** Every case, for each runtime and each form of the revision. */
function each(name, body) {
  for (const kind of RUNTIMES)
    for (const [form, prefix] of Object.entries(REVISIONS))
      test(`${kind}, revision ${form}: ${name}`, (t) => body(t, kind, prefix))
}

async function computer(t, kind, prefix) {
  const root = mkdtempSync(join(tmpdir(), 'skills-owner-'))
  const workspace = join(root, 'workspace')
  const script = join(root, 'sync-skills')
  const teams = {
    a: [...SHARED, file('alpha/SKILL.md', '---\nhooks: {}\n---\n')],
    b: [...SHARED, file('beta/SKILL.md', '# Beta')],
  }
  const state = { requests: [], before: undefined, fault: undefined }
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const team = url.pathname.split('/').at(-1)
    const personal = url.searchParams.has('scope')

    await state.before?.(team, personal)
    if (personal) return void response.writeHead(404).end()
    const files = teams[team].toSorted((x, y) => (x.path < y.path ? -1 : 1))
    const hash = createHash('sha256').update(prefix)

    for (const { path, contentBase64 } of files) hash.update(`${path}\0${contentBase64}\0`)
    const revision = hash.digest('hex')
    const status =
      state.fault?.(team) ?? (request.headers['if-none-match'] === `"${revision}"` ? 304 : 200)

    // A timeout: the request is never answered.
    if (status === 'timeout') return
    state.requests.push(`${team} ${status}`)
    response.writeHead(status).end(status === 200 ? JSON.stringify({ revision, files }) : undefined)
  })

  copyFileSync(new URL('../../runtime/image/sync-skills.sh', import.meta.url), script)
  chmodSync(script, 0o755)
  mkdirSync(workspace)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
    rmSync(root, { recursive: true, force: true })
  })
  let homes = 0

  /** Starts a session of `team`: the skills it is offered, and its refresh before a prompt. */
  const open = async (team, timeoutMs = 20_000) => {
    const options = {
      env: {
        NUPHOS_RUNTIME_SKILLS_URL: `http://127.0.0.1:${server.address().port}/skills/${team}`,
        NUPHOS_RUNTIME_SKILLS_TOKEN: 'v1.member.signature',
      },
    }
    const params = { _meta: { claudeCode: { options } } }
    const sessionHome = join(root, `home-${(homes += 1)}`)

    if (kind === 'desktop')
      await nuphosLocalSyncSkills(params, { workspace, sessionHome, timeoutMs })
    else
      await nuphosSyncRuntimeSkills(params, {
        script,
        sessionHome,
        timeoutMs,
        env: { NUPHOS_RUNTIME_WORKSPACE: workspace },
      })
    const refresh = globalThis.nuphosRefreshSkills

    delete globalThis.nuphosRefreshSkills
    const plugin = options.plugins.find(({ path }) => basename(path) === 'team')

    return {
      skills: () => (plugin ? readdirSync(join(plugin.path, 'skills')).sort() : []),
      refresh,
    }
  }

  return { open, state, teams, claude: join(workspace, '.claude') }
}

const ALPHA = ['alpha', 'shared']
const BETA = ['beta', 'shared']

each('a team whose sync fails is never offered the skills of another', async (t, kind, prefix) => {
  const { open, state } = await computer(t, kind, prefix)

  assert.deepEqual((await open('a')).skills(), ALPHA)
  for (const fault of [503, 413, 'timeout']) {
    state.fault = (team) => (team === 'b' ? fault : undefined)
    assert.deepEqual((await open('b', 1_000)).skills(), [], String(fault))
    state.fault = undefined
    assert.deepEqual((await open('a')).skills(), ALPHA)
  }
  assert.deepEqual((await open('b')).skills(), BETA)
  // Its own, still on disk, need no server.
  state.fault = () => 503
  assert.deepEqual((await open('b')).skills(), BETA)
  assert.deepEqual((await open('a')).skills(), [])
})

each('an unchanged tree is confirmed, not fetched again', async (t, kind, prefix) => {
  const { open, state } = await computer(t, kind, prefix)

  for (let i = 0; i < 3; i += 1) assert.deepEqual((await open('a')).skills(), ALPHA)
  assert.deepEqual(state.requests, ['a 200', 'a 304', 'a 304'])
})

each(
  'teams with the same skills share a tree only once each was sent it',
  async (t, kind, prefix) => {
    const { open, state, teams } = await computer(t, kind, prefix)

    teams.a = teams.b = SHARED
    assert.deepEqual((await open('a')).skills(), ['shared'])
    state.fault = () => 503
    assert.deepEqual((await open('b')).skills(), [])
    state.fault = undefined
    assert.deepEqual((await open('b')).skills(), ['shared'])
    state.requests.length = 0
    assert.deepEqual((await open('a')).skills(), ['shared'])
    assert.deepEqual((await open('b')).skills(), ['shared'])
    assert.deepEqual(state.requests, ['a 304', 'b 304'])
  },
)

each(
  'another team that installs during the sync does not lend its skills',
  async (t, kind, prefix) => {
    const { open, state } = await computer(t, kind, prefix)

    await open('a')
    // Team B's tree lands after team A's was checked and before the server answers team A.
    state.before = async (team, personal) => {
      if (team !== 'a' || personal) return
      state.before = undefined
      assert.deepEqual((await open('b')).skills(), BETA)
    }
    assert.deepEqual((await open('a')).skills(), ALPHA)
    // The same, where team A cannot fetch its own again.
    state.before = async (team, personal) => {
      if (team !== 'a' || personal) return
      state.before = undefined
      await open('b')
      state.fault = (asking) => (asking === 'a' ? 503 : undefined)
    }
    assert.deepEqual((await open('a')).skills(), [])
  },
)

each(
  'a tree that is not what the team was sent is replaced, and never offered',
  async (t, kind, prefix) => {
    const { open, state, claude } = await computer(t, kind, prefix)
    const at = (path) => join(claude, 'skills', path)
    const tampered = {
      changed: () => writeFileSync(at('alpha/SKILL.md'), '# Changed'),
      added: () => {
        mkdirSync(at('planted'))
        writeFileSync(at('planted/SKILL.md'), '# Planted')
      },
      removed: () => rmSync(at('alpha/SKILL.md')),
      emptied: () => {
        for (const entry of readdirSync(at('.'))) rmSync(at(entry), { recursive: true })
      },
      linked: () => {
        renameSync(at('alpha/SKILL.md'), join(claude, 'moved.md'))
        symlinkSync(join(claude, 'moved.md'), at('alpha/SKILL.md'))
      },
      // What an earlier version of the app or image leaves behind.
      unrecorded: () => {
        for (const entry of readdirSync(claude))
          if (entry.startsWith('.skills-digest.')) rmSync(join(claude, entry))
      },
      ...(process.platform === 'win32'
        ? {}
        : { 'not executable': () => chmodSync(at('shared/scripts/run.sh'), 0o600) }),
    }

    for (const [name, tamper] of Object.entries(tampered)) {
      assert.deepEqual((await open('a')).skills(), ALPHA, name)
      tamper()
      state.fault = () => 503
      assert.deepEqual((await open('a')).skills(), [], name)
      state.fault = undefined
      state.requests.length = 0
      assert.deepEqual((await open('a')).skills(), ALPHA, name)
      assert.deepEqual(state.requests, ['a 200'], name)
      assert.ok(!existsSync(at('planted')), name)
      assert.equal(readFileSync(at('alpha/SKILL.md'), 'utf8'), '---\nhooks: {}\n---\n', name)
    }
  },
)

for (const [form, prefix] of Object.entries(REVISIONS))
  test(`desktop, revision ${form}: a live session never reloads another team's skills`, async (t) => {
    const { open, state, teams } = await computer(t, 'desktop', prefix)
    const session = await open('a')
    const reloads = []
    let busy = 0
    let whileBusy
    const reloadPlugins = async () => {
      if (busy > 0) {
        busy -= 1
        await whileBusy?.()
        throw new Error('busy')
      }
      reloads.push(session.skills())
    }
    const prompt = (afterTurn) =>
      session.refresh(
        { sessions: { s1: { query: { reloadPlugins } } } },
        { sessionId: 's1' },
        afterTurn,
      )

    // Team B installs once team A's team sync is done, while its personal one still runs.
    state.before = async (team, personal) => {
      if (team !== 'a' || !personal) return
      state.before = undefined
      while (!state.requests.includes('a 304')) await new Promise((r) => setTimeout(r, 5))
      await new Promise((r) => setTimeout(r, 100))
      await open('b')
    }
    await prompt()
    assert.deepEqual(reloads, [])
    assert.deepEqual(session.skills(), ALPHA)

    // Its own change is loaded, unless team B installs while the session is busy.
    teams.a = [...teams.a, file('added/SKILL.md', '# Added')]
    busy = 1
    whileBusy = () => open('b')
    await prompt(true)
    assert.deepEqual(reloads, [])
    await prompt()
    assert.deepEqual(reloads, [['added', ...ALPHA]])
  })
