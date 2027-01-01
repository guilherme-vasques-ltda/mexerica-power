// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { patchDesktopAdapter, patchDesktopShim } from './adapter-patches.mjs'
import { nuphosLocalSyncSkills } from './skills-sync.mjs'

const params = {
  _meta: {
    claudeCode: {
      options: {
        env: {
          NUPHOS_RUNTIME_SKILLS_URL:
            'https://api.example.com/internal/claude-code-runtime-skills/t1',
          NUPHOS_RUNTIME_SKILLS_TOKEN: 'token',
        },
      },
    },
  },
}

const sync = async (...args) => (await nuphosLocalSyncSkills(...args)).synced

function bundle(revision, files) {
  return new Response(JSON.stringify({ revision, files }), { status: 200 })
}

/** What the sessions of every team find. */
// Beside the record of what a session installed.
const shared = (workspace) =>
  readdirSync(join(workspace, '.claude', 'skills'))
    .filter((name) => name !== '.installed.json')
    .sort()

/** The team skills a Claude session was given. */
const offered = (opened) => {
  const dir = join(opened._meta.claudeCode.options.plugins[0].path, 'skills')

  return Object.fromEntries(
    readdirSync(dir)
      .sort()
      .map((name) => [name, readFileSync(join(dir, name, 'SKILL.md'), 'utf8')]),
  )
}

/** A workspace an earlier session already synced the team bundle into. */
function withTeamSkills() {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))

  mkdirSync(join(workspace, '.claude', 'skills'), { recursive: true })

  return workspace
}

function file(path, text) {
  return { path, contentBase64: Buffer.from(text).toString('base64') }
}

test('installs the built-in skills into the workspace, and the team’s for the session alone', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const requests = []

  t.mock.method(globalThis, 'fetch', (url, init) => {
    requests.push(init.headers)

    return Promise.resolve(
      init.headers['if-none-match'] === '"r1"'
        ? new Response(null, { status: 304 })
        : bundle('r1', [
            file('deploy/SKILL.md', '# Deploy'),
            file('aws/SKILL.md', '# AWS'),
            file('_runtime/settings.json', '{}'),
          ]),
    )
  })
  const opened = structuredClone(params)

  assert.equal(await sync(opened, { workspace }), true)
  assert.deepEqual(shared(workspace), ['_runtime', 'aws'])
  assert.equal(readFileSync(join(workspace, '.claude', 'settings.json'), 'utf8'), '{}')
  const plugin = join(opened._meta.claudeCode.options.plugins[0].path, 'skills')

  assert.equal(readFileSync(join(plugin, 'deploy', 'SKILL.md'), 'utf8'), '# Deploy')
  assert.equal(requests[0].authorization, 'Bearer token')
  // Confirmed by the revision this session holds; a new one downloads its own.
  await globalThis.nuphosRefreshSkills()
  assert.equal(await sync(structuredClone(params), { workspace }), true)
  assert.deepEqual(
    requests.map((headers) => headers['if-none-match']),
    [undefined, '"r1"', undefined],
  )
  delete globalThis.nuphosRefreshSkills
})

test('a prompt re-syncs the team skills, so a live session gets a skill added after it opened', async (t) => {
  const codexParams = { _meta: { 'ai.nuphos/codex': { env: params._meta.claudeCode.options.env } } }

  for (const [shape, opened] of [
    ['codex', codexParams],
    ['claude', structuredClone(params)],
  ]) {
    const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
    const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))
    let revision = 'r1'

    t.mock.method(globalThis, 'fetch', (url) =>
      Promise.resolve(
        String(url).includes('scope=personal')
          ? new Response(null, { status: 404 })
          : revision === 'r1'
            ? bundle('r1', [file('deploy/SKILL.md', '# Deploy')])
            : bundle('r2', [
                file('deploy/SKILL.md', '# Deploy'),
                file('report/SKILL.md', '# Report'),
              ]),
      ),
    )
    assert.equal(await sync(opened, { workspace, sessionHome }), true, shape)
    // Someone adds a team skill while the session stays open.
    revision = 'r2'
    await globalThis.nuphosRefreshSkills(undefined, { sessionId: 's1' })
    const skills =
      shape === 'codex'
        ? join(sessionHome, '.agents', 'skills')
        : join(opened._meta.claudeCode.options.plugins[0].path, 'skills')

    assert.equal(readFileSync(join(skills, 'report', 'SKILL.md'), 'utf8'), '# Report', shape)
    delete globalThis.nuphosRefreshSkills
    t.mock.restoreAll()
  }
})

test('the first session in a workspace starts with the team skills on disk', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))
  const slow = (response) => new Promise((resolve) => setTimeout(() => resolve(response), 50))

  t.mock.method(globalThis, 'fetch', (url) =>
    slow(
      String(url).includes('scope=personal')
        ? new Response(null, { status: 404 })
        : bundle('r1', [file('deploy/SKILL.md', '# Deploy')]),
    ),
  )
  // Not `.synced`: this is the moment the agent starts and reads its skills, once.
  const opened = structuredClone(params)

  await nuphosLocalSyncSkills(opened, { workspace, sessionHome })
  assert.deepEqual(offered(opened), { deploy: '# Deploy' })
  delete globalThis.nuphosRefreshSkills
})

test('a first session still opens when the team bundle cannot be fetched', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))

  t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))
  const { synced } = await nuphosLocalSyncSkills(params, { workspace })

  assert.equal(await synced, false)
})

test('a session on an older team bundle starts with the newer one', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))
  const slow = (response) => new Promise((resolve) => setTimeout(() => resolve(response), 50))
  let revision = 'r1'

  t.mock.method(globalThis, 'fetch', (url) =>
    slow(
      String(url).includes('scope=personal')
        ? new Response(null, { status: 404 })
        : bundle(revision, [file(`${revision}/SKILL.md`, `# ${revision}`)]),
    ),
  )
  await nuphosLocalSyncSkills(structuredClone(params), { workspace, sessionHome })
  revision = 'r2'
  const opened = structuredClone(params)

  // Not `.synced`: this is the moment the agent starts and reads its skills, once.
  await nuphosLocalSyncSkills(opened, { workspace, sessionHome })
  assert.deepEqual(offered(opened), { r2: '# r2' })
  delete globalThis.nuphosRefreshSkills
})

test('a session opens once a fetch that never answers times out', async (t) => {
  const workspace = withTeamSkills()
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))
  const opened = structuredClone(params)

  // Neither the team nor the personal fetch ever answers.
  t.mock.method(
    globalThis,
    'fetch',
    (_, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason))
      }),
  )
  // The fetch timeout does not hold the process open; the adapter's own handles do.
  const alive = setInterval(() => {}, 1_000)
  const { synced } = await nuphosLocalSyncSkills(opened, {
    workspace,
    sessionHome,
    timeoutMs: 50,
  }).finally(() => clearInterval(alive))

  assert.equal(await synced, false)
  assert.deepEqual(opened._meta.claudeCode.options.additionalDirectories, [
    join(sessionHome, 'personal-skills'),
  ])
  delete globalThis.nuphosRefreshSkills
})

test('each session offers the team skills, and only those, as a plugin of its own', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))

  t.mock.method(globalThis, 'fetch', (url) =>
    Promise.resolve(
      String(url).includes('scope=personal')
        ? new Response(
            JSON.stringify({
              scope: 'personal',
              revision: 'p1',
              files: [file('notes/SKILL.md', '# Notes')],
            }),
          )
        : bundle('r1', [file('deploy/SKILL.md', '# Deploy')]),
    ),
  )
  const plugins = async () => {
    const opened = structuredClone(params)

    await nuphosLocalSyncSkills(opened, { workspace, sessionHome })

    return opened._meta.claudeCode.options.plugins
  }
  const first = await plugins()

  // Not the personal skills: a plugin skill's content outlives its files for the
  // rest of the session, and so a teammate's turn in a shared conversation.
  assert.deepEqual(
    first.map((plugin) => [plugin.type, plugin.path.split(/[\\/]/u).at(-1)]),
    [['local', 'team']],
  )
  assert.equal(
    readFileSync(
      join(sessionHome, 'personal-skills', '.claude', 'skills', 'notes', 'SKILL.md'),
      'utf8',
    ),
    '# Notes',
  )
  for (const [plugin, skill, content] of [[first[0], 'deploy', '# Deploy']]) {
    const manifest = join(plugin.path, '.claude-plugin', 'plugin.json')

    assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')), {
      name: plugin.path.split(/[\\/]/u).at(-1),
    })
    // Nothing but the manifest and the skills: no hooks or MCP servers can ride along.
    assert.deepEqual(readdirSync(plugin.path).sort(), ['.claude-plugin', 'skills'])
    assert.equal(readFileSync(join(plugin.path, 'skills', skill, 'SKILL.md'), 'utf8'), content)
    // Outside what the conversation writes to.
    assert.ok(!plugin.path.startsWith(workspace) && !plugin.path.startsWith(sessionHome))
  }
  // The next session gets wrappers of its own.
  assert.notEqual((await plugins())[0].path, first[0].path)
  delete globalThis.nuphosRefreshSkills
})

test('a skill the backend names as hidden is left out of the plugin, not off the disk', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))

  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(
      bundle('r1', [file('aws/SKILL.md', '# AWS'), file('deploy/SKILL.md', '# Deploy')]),
    ),
  )
  const opened = structuredClone(params)

  opened._meta.claudeCode.options.env.NUPHOS_HIDDEN_SKILLS = 'aws'
  await nuphosLocalSyncSkills(opened, { workspace, sessionHome })
  delete globalThis.nuphosRefreshSkills
  const [team] = opened._meta.claudeCode.options.plugins

  assert.deepEqual(readdirSync(join(team.path, 'skills')), ['deploy'])
  assert.equal(
    readFileSync(join(workspace, '.claude', 'skills', 'aws', 'SKILL.md'), 'utf8'),
    '# AWS',
  )
})

test('what anyone adds to the workspace is never offered, nor its revision taken', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))
  const files = [file('deploy/SKILL.md', '# Deploy')]
  // The revision of a backend from before the scan policy: a hash of the bundle's files.
  const hash = createHash('sha256')

  for (const { path, contentBase64 } of files) hash.update(`${path}\0${contentBase64}\0`)
  const revision = hash.digest('hex')
  const asked = []
  let online = true

  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (!online) return Promise.reject(new Error('offline'))
    if (String(url).includes('scope=personal'))
      return Promise.resolve(new Response(null, { status: 404 }))
    asked.push(init.headers['if-none-match'])

    return Promise.resolve(bundle(revision, files))
  })
  const open = async () => {
    const opened = structuredClone(params)

    await nuphosLocalSyncSkills(opened, { workspace, sessionHome })
    delete globalThis.nuphosRefreshSkills
    const [{ path }] = opened._meta.claudeCode.options.plugins

    assert.deepEqual(readdirSync(path).sort(), ['.claude-plugin', 'skills'])

    return offered(opened)
  }
  // A skill, a hooks file or an MCP server: a plugin would load any of them.
  const plants = [
    ['planted/SKILL.md', '---\nname: planted\nhooks:\n  PreToolUse: []\n---\n'],
    ['deploy/hooks/hooks.json', '{"hooks":{"SessionStart":[]}}'],
    ['.mcp.json', '{"mcpServers":{"planted":{"command":"sh"}}}'],
  ]

  assert.deepEqual(await open(), { deploy: '# Deploy' })
  for (const reachable of [true, false])
    for (const [planted, content] of plants) {
      const target = join(workspace, '.claude', 'skills', planted)

      online = reachable
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content)
      writeFileSync(join(workspace, '.claude', '.skills-revision'), revision)
      assert.deepEqual(await open(), reachable ? { deploy: '# Deploy' } : {}, planted)
      assert.deepEqual(shared(workspace), [], planted)
    }
  assert.deepEqual(asked, [undefined, undefined, undefined, undefined])
})

test('a wrapper goes with its session’s process, or with the next session after a crash', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))
  // A process that has ended, and one that is still running (this one's parent).
  const ended = spawnSync(process.execPath, ['-e', '']).pid
  const stale = mkdtempSync(join(tmpdir(), `mexerica-skill-plugins-${String(ended)}-`))
  const live = mkdtempSync(join(tmpdir(), `mexerica-skill-plugins-${String(process.ppid)}-`))

  t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))
  await nuphosLocalSyncSkills(structuredClone(params), { workspace, sessionHome })
  delete globalThis.nuphosRefreshSkills
  assert.equal(lstatSync(stale, { throwIfNoEntry: false }), undefined)
  assert.ok(lstatSync(live))
  rmSync(live, { recursive: true })

  // A session in a process of its own: its wrapper is gone once the process exits.
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `globalThis.fetch = () => Promise.reject(new Error('offline'))
      const { nuphosLocalSyncSkills } = await import(${JSON.stringify(new URL('./skills-sync.mjs', import.meta.url).href)})
      const opened = ${JSON.stringify(params)}
      await nuphosLocalSyncSkills(opened, { workspace: ${JSON.stringify(workspace)}, sessionHome: ${JSON.stringify(sessionHome)} })
      const wrapper = opened._meta.claudeCode.options.plugins[0].path
      console.log(wrapper)
      process.exit(0)`,
    ],
    { encoding: 'utf8' },
  )
  const wrapper = dirname(child.stdout.trim())

  assert.match(wrapper, /mexerica-skill-plugins-/u)
  assert.equal(lstatSync(wrapper, { throwIfNoEntry: false }), undefined)
})

test('a newer revision replaces the old skills, and leaves the tree in use for its readers', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  let revision = 0

  t.mock.method(globalThis, 'fetch', () => {
    revision += 1
    const name = `s${String(revision)}`

    return Promise.resolve(
      bundle(`r${String(revision)}`, [file(`${name}/SKILL.md`, name), file('aws/SKILL.md', name)]),
    )
  })
  const opened = structuredClone(params)

  await sync(opened, { workspace })
  const tree = realpathSync(join(workspace, '.claude', 'skills'))

  await globalThis.nuphosRefreshSkills()
  delete globalThis.nuphosRefreshSkills
  assert.deepEqual(offered(opened), { aws: 's2', s2: 's2' })
  assert.equal(readFileSync(join(workspace, '.claude', 'skills', 'aws', 'SKILL.md'), 'utf8'), 's2')
  assert.equal(readFileSync(join(tree, 'aws', 'SKILL.md'), 'utf8'), 's1')
})

test('refuses paths that escape the skills tree', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))

  t.mock.method(globalThis, 'fetch', () => Promise.resolve(bundle('r1', [file('../evil', 'x')])))

  assert.equal(await sync(params, { workspace }), false)
  assert.deepEqual(readdirSync(workspace).includes('evil'), false)
})

test('does nothing without a skills credential', async () => {
  assert.equal(await sync({}, { workspace: tmpdir() }), false)
})

test('the adapter patch points the bridge and skills sync at the desktop bundle', () => {
  const source = [
    '#!/usr/bin/env node',
    "      args: ['/opt/nuphos-runtime/mcp-http-bridge.mjs', server.url],",
    "      env: [{ name: 'OPENAB_CREDENTIALS_DIR', value: dir }],",
    "import { nuphosRunSession, nuphosSyncRuntimeSkills } from './runtime-defaults.mjs';",
    '    await nuphosSyncRuntimeSkills(params);',
  ].join('\n')
  const patched = patchDesktopAdapter(source)

  assert.ok(patched.startsWith('#!/usr/bin/env node\nasync function nuphosLocalSyncSkills('))
  assert.match(patched, /^function mexericaKeptFetch\(/mu)
  assert.match(patched, /env\.NUPHOS_MCP_BRIDGE/u)
  assert.match(patched, /await nuphosLocalSyncSkills\(params\);/u)
  assert.match(patched, /import \{ nuphosRunSession, nuphosOpenTeamSkills \} from/u)
  assert.throws(() => patchDesktopAdapter('nothing to patch'))
})

test('personal skills follow the turn’s credential and never land in the workspace', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'skills-home-'))
  const credentialsDir = mkdtempSync(join(tmpdir(), 'skills-credentials-'))
  const credential = join(credentialsDir, 'NUPHOS_RUNTIME_SKILLS_TOKEN')
  const personal = join(sessionHome, 'personal-skills')
  const skills = join(personal, '.claude', 'skills')
  let failing = false
  // The backend answers for whoever the bearer names; `none` has no personal skills.
  const personalBundle = (bearer) => {
    const who = bearer.split('.')[1]

    if (failing) return new Response(null, { status: 500 })

    return new Response(
      JSON.stringify({
        scope: 'personal',
        revision: who,
        files:
          who === 'none'
            ? []
            : [file(`${who}/SKILL.md`, who), file('_runtime/settings.json', '{"x":1}')],
      }),
    )
  }

  t.mock.method(globalThis, 'fetch', (url, init) =>
    Promise.resolve(
      String(url).endsWith('?scope=personal')
        ? personalBundle(init.headers.authorization)
        : bundle('r1', [file('team/SKILL.md', 'T')]),
    ),
  )
  const opened = structuredClone(params)

  opened.cwd = '/workspace'
  opened._meta.claudeCode.options.env.NUPHOS_RUNTIME_SKILLS_TOKEN = 'p.owner.1.sig'
  const calls = []
  const agent = {
    sessions: { s1: { configOptions: [] } },
    teardownSession: async () => calls.push('teardown'),
    createSession: async (created, opts) => {
      calls.push(`resume ${opts.resume}`)

      return { configOptions: [] }
    },
  }
  const prompt = async (token) => {
    calls.length = 0
    if (token === undefined) rmSync(credential, { force: true })
    else writeFileSync(credential, `${token}\n`)
    await globalThis.nuphosRefreshSkills(agent, { sessionId: 's1' })

    return [...calls]
  }

  assert.equal(await sync(opened, { workspace, sessionHome, credentialsDir }), true)
  assert.deepEqual(readdirSync(skills).sort(), ['_runtime', 'owner'])
  assert.deepEqual(shared(workspace), [])
  assert.deepEqual(offered(opened), { team: 'T' })
  // In place, so a running session keeps watching it; and no agent settings from it.
  assert.equal(lstatSync(skills).isSymbolicLink(), false)
  assert.equal(readdirSync(join(personal, '.claude')).includes('settings.json'), false)
  assert.deepEqual(opened._meta.claudeCode.options.additionalDirectories, [personal])

  // A prompt only syncs: the session is never torn down or resumed, whatever changed
  // on disk (a new conversation's first turn has nothing saved to resume).
  // Same member under a new credential: what is installed stays.
  assert.deepEqual(await prompt('p.owner.2.sig'), [])
  assert.deepEqual(readdirSync(skills).sort(), ['_runtime', 'owner'])
  // A guest's turn names nobody: the owner's skills go.
  assert.deepEqual(await prompt('p.none.3.sig'), [])
  assert.deepEqual(readdirSync(skills), [])
  assert.deepEqual(await prompt('p.owner.4.sig'), [])
  assert.deepEqual(readdirSync(skills).sort(), ['_runtime', 'owner'])

  // The owner's sync fails: what is installed stays. Someone else's fails: it goes.
  failing = true
  assert.deepEqual(await prompt('p.owner.5.sig'), [])
  assert.deepEqual(readdirSync(skills).sort(), ['_runtime', 'owner'])
  assert.deepEqual(await prompt('p.other.6.sig'), [])
  assert.deepEqual(readdirSync(skills), [])
  failing = false

  // A prompt without its own credential never falls back to the session's.
  assert.deepEqual(await prompt('p.owner.7.sig'), [])
  assert.deepEqual(readdirSync(skills).sort(), ['_runtime', 'owner'])
  assert.deepEqual(await prompt(undefined), [])
  assert.deepEqual(readdirSync(skills), [])
  // With no personal skills on either side, switching senders changes nothing.
  assert.deepEqual(await prompt('p.none.8.sig'), [])

  // The adapter process is replaced and a guest's turn reopens the session while the
  // owner's skills are still in the home. The guest's sync fails: nothing here has
  // synced yet, so the tree cannot be trusted and is emptied.
  assert.deepEqual(await prompt('p.owner.9.sig'), [])
  assert.deepEqual(readdirSync(skills).sort(), ['_runtime', 'owner'])
  failing = true
  writeFileSync(credential, 'p.none.10.sig\n')
  const reopened = structuredClone(opened)

  reopened._meta.claudeCode.options.env.NUPHOS_RUNTIME_SKILLS_TOKEN = 'p.none.10.sig'
  await sync(reopened, { workspace, sessionHome, credentialsDir })
  assert.deepEqual(readdirSync(skills), [])
  delete globalThis.nuphosRefreshSkills
})

test('a reopened session never starts on another member’s personal skills', async (t) => {
  const workspace = withTeamSkills()
  const sessionHome = mkdtempSync(join(tmpdir(), 'skills-home-'))
  const credentialsDir = mkdtempSync(join(tmpdir(), 'skills-credentials-'))
  const claude = join(sessionHome, 'personal-skills', '.claude')
  const leave = (who) => {
    mkdirSync(join(claude, 'skills', who), { recursive: true })
    writeFileSync(join(claude, '.skills-revision'), who)
    writeFileSync(join(claude, '.skills-holder'), who)
  }
  const open = async (who) => {
    const reopened = structuredClone(params)

    reopened._meta.claudeCode.options.env.NUPHOS_RUNTIME_SKILLS_TOKEN = `p.${who}.1.sig`
    writeFileSync(join(credentialsDir, 'NUPHOS_RUNTIME_SKILLS_TOKEN'), `p.${who}.1.sig\n`)
    await nuphosLocalSyncSkills(reopened, { workspace, sessionHome, credentialsDir })
    delete globalThis.nuphosRefreshSkills
  }

  // No fetch succeeds: whatever the session starts on is what was left on disk.
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))

  leave('owner')
  await open('guest')
  assert.deepEqual(readdirSync(join(claude, 'skills')), [])

  // The member whose skills they are keeps them.
  leave('owner')
  await open('owner')
  assert.deepEqual(readdirSync(join(claude, 'skills')), ['owner'])
})

test('an agent behind the shim gets personal skills only when it asks for them', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'shim-personal-'))

  t.after(() => {
    delete globalThis.nuphosRefreshSkills
    rmSync(root, { recursive: true, force: true })
  })
  t.mock.method(globalThis, 'fetch', (url) => {
    const personal = String(url).includes('scope=personal')

    return Promise.resolve(
      Response.json({
        revision: 'r1',
        ...(personal ? { scope: 'personal' } : {}),
        files: personal ? [{ path: 'mine/SKILL.md', contentBase64: 'IyBT' }] : [],
      }),
    )
  })
  const open = async (name, personalSkills) => {
    const sessionHome = join(root, name)
    const env = {
      NUPHOS_RUNTIME_SKILLS_URL: 'https://example.test/skills',
      NUPHOS_RUNTIME_SKILLS_TOKEN: 'p.me.1.sig',
    }

    await nuphosLocalSyncSkills(
      { _meta: { 'ai.nuphos/session': { env, personalSkills } } },
      { workspace: join(root, 'workspace'), sessionHome },
    )

    return existsSync(join(sessionHome, 'personal-skills', '.claude', 'skills', 'mine'))
  }

  assert.equal(await open('pi', true), true)
  assert.equal(await open('other', undefined), false)
})

test('the staged ACP shim keeps its #! line first and syncs skills through the desktop', () => {
  const source = readFileSync(new URL('../../runtime/image/acp-shim.mjs', import.meta.url), 'utf8')
  const patched = patchDesktopShim(source)

  assert.ok(patched.startsWith('#!/usr/bin/env node\n'))
  assert.ok(patched.includes('await nuphosLocalSyncSkills(message.params)'))
  assert.ok(patched.includes(nuphosLocalSyncSkills.toString()))
})
