// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { patchDesktopAdapter } from './adapter-patches.mjs'
import { nuphosReloadSkillPlugins } from './skills-reload.mjs'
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

const file = (path, text) => ({ path, contentBase64: Buffer.from(text).toString('base64') })

/** The backend's bundle: its revision is a hash of the files. */
function bundleOf(files) {
  const hash = createHash('sha256')

  for (const { path, contentBase64 } of files) hash.update(`${path}\0${contentBase64}\0`)

  return { revision: hash.digest('hex'), files }
}

/** A live session on the team skills `files`, and a backend whose skills can change. */
async function openSession(t, files) {
  const workspace = mkdtempSync(join(tmpdir(), 'skills-'))
  const sessionHome = mkdtempSync(join(tmpdir(), 'home-'))
  let current = bundleOf(files)

  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (String(url).includes('scope=personal'))
      return Promise.resolve(new Response(null, { status: 404 }))

    return Promise.resolve(
      init.headers['if-none-match'] === `"${current.revision}"`
        ? new Response(null, { status: 304 })
        : new Response(JSON.stringify(current)),
    )
  })
  t.after(() => delete globalThis.nuphosRefreshSkills)
  const opened = structuredClone(params)

  await nuphosLocalSyncSkills(opened, { workspace, sessionHome })
  const calls = { reloads: [], listed: [] }
  const agent = {
    sessions: {
      s1: { query: { reloadPlugins: async (options) => void calls.reloads.push(options) } },
    },
    sendAvailableCommandsUpdate: async (sessionId) => void calls.listed.push(sessionId),
  }
  const wrapper = join(opened._meta.claudeCode.options.plugins[0].path, 'skills')

  return {
    agent,
    calls,
    wrapper,
    links: () => readdirSync(wrapper).sort(),
    publish: (next) => (current = bundleOf(next)),
    refresh: (afterTurn) => globalThis.nuphosRefreshSkills(agent, { sessionId: 's1' }, afterTurn),
  }
}

test('a team skill created mid-conversation is loaded and listed as the turn ends', async (t) => {
  const deploy = file('deploy/SKILL.md', '# Deploy')
  const session = await openSession(t, [deploy])

  assert.deepEqual(session.links(), ['deploy'])
  session.publish([deploy, file('nuphos-visualize/SKILL.md', '# Visualize')])
  const reloaded = await session.refresh(true)

  assert.deepEqual(session.links(), ['deploy', 'nuphos-visualize'])
  assert.deepEqual(session.calls.reloads, [{ refuseIfBusy: true }])
  assert.deepEqual(session.calls.listed, ['s1'])
  assert.equal(reloaded, true)
  // Nothing changed since: no reload, no new list.
  assert.equal(await session.refresh(true), false)
  assert.equal(session.calls.reloads.length, 1)

  // A deleted skill leaves the session too.
  session.publish([file('nuphos-visualize/SKILL.md', '# Visualize')])
  assert.equal(await session.refresh(), true)
  assert.deepEqual(session.links(), ['nuphos-visualize'])
  assert.equal(session.calls.listed.length, 2)
})

test('a busy session is retried, and a tree changed on disk is never reloaded', async (t) => {
  const session = await openSession(t, [file('deploy/SKILL.md', '# Deploy')])
  const query = session.agent.sessions.s1.query
  let busy = 2

  query.reloadPlugins = async () => {
    if (busy-- > 0) throw Object.assign(new Error('busy'), { errorCode: 'reload_plugins_busy' })
  }
  session.publish([file('deploy/SKILL.md', '# Deploy'), file('lint/SKILL.md', '# Lint')])
  // One try before a prompt: while busy, each next sync tries again.
  assert.equal(await session.refresh(), false)
  assert.deepEqual(session.calls.listed, [])
  assert.equal(await session.refresh(), false)
  assert.equal(await session.refresh(), true)
  assert.deepEqual(session.calls.listed, ['s1'])

  // A file edited since the download is not reloaded.
  session.publish([file('lint/SKILL.md', '# Lint')])
  await session.refresh()
  const listed = session.calls.listed.length

  session.publish([file('lint/SKILL.md', '# Lint v2')])
  busy = 1
  assert.equal(await session.refresh(), false)
  writeFileSync(join(session.wrapper, 'lint', 'SKILL.md'), 'tampered')
  assert.equal(await session.refresh(), false)
  assert.equal(session.calls.listed.length, listed)
  // The next sync downloads them again.
  assert.equal(await session.refresh(), true)
  assert.equal(readFileSync(join(session.wrapper, 'lint', 'SKILL.md'), 'utf8'), '# Lint v2')
})

test('retries a busy reload after a turn until it is served', async () => {
  let busy = 2
  const reloads = []
  const agent = {
    sessions: {
      s1: {
        query: {
          reloadPlugins: async () => {
            reloads.push(busy)
            if (busy-- > 0) throw new Error('busy')
          },
        },
      },
    },
  }
  const team = { revision: 'r2', loaded: 'r1', intact: () => true }

  assert.equal(await nuphosReloadSkillPlugins(agent, 's1', team, { attempts: 5, retryMs: 1 }), true)
  assert.deepEqual(reloads, [2, 1, 0])
  assert.equal(team.loaded, 'r2')
})

test('the Claude adapter re-syncs skills before and after ordinary turns, but never for voice', () => {
  const source = [
    "      args: ['/opt/nuphos-runtime/mcp-http-bridge.mjs', server.url],",
    "      env: [{ name: 'OPENAB_CREDENTIALS_DIR', value: dir }],",
    "import { nuphosRunSession, nuphosSyncRuntimeSkills } from './runtime-defaults.mjs';",
    '    await nuphosSyncRuntimeSkills(params);',
    '    for (const server of nuphosBridgeMcpServers(params.mcpServers)) {',
    '    const isolated = nuphosSessionHomeEnv(sessionEnv, runtimeEnv)',
    '    ...nuphosSessionHomeEnv(userProvidedOptions?.env),',
    '    async prompt(params) {',
    '        if (!params.nuphosSteer) await globalThis.nuphosRefreshSkills?.(this, params);',
    '        return run(params)',
    '    }',
  ].join('\n')
  const patched = patchDesktopAdapter(source, 'claude-code')

  assert.match(patched, /async function nuphosReloadSkillPlugins\(/u)
  assert.match(
    patched,
    /return await this\.nuphos_promptTurn\(params\);\n\s+\} finally \{\n\s+if \(!globalThis\.mexericaVoiceTurnSessions\?\.has\(params\.sessionId\)\) void globalThis\.nuphosRefreshSkills\?\.\(this, params, true\);/u,
  )
  assert.match(
    patched,
    /async nuphos_promptTurn\(params\) \{\n\s+if \(!params\.nuphosSteer && !globalThis\.mexericaVoiceTurnSessions\?\.has\(params\.sessionId\)\) await globalThis\.nuphosRefreshSkills\?\.\(this, params\);\n\s+return run\(params\)/u,
  )
})
