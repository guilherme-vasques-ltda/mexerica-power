// Two teams on one runtime, run by the image's tests and by Desktop's against their own
// skills sync, a real HTTP server in place of the backend, and nothing else replaced.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import fs from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { nuphosSessionHomeEnv } from '../image/session-home.mjs'

const encode = (text) => Buffer.from(text).toString('base64')
const read = (...parts) => {
  try {
    return readFileSync(join(...parts), 'utf8')
  } catch {
    return undefined
  }
}
const list = (dir) => {
  try {
    return readdirSync(dir)
      .filter((name) => name !== '.installed.json')
      .sort()
  } catch {
    return []
  }
}

const write = (file, text) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
/** Every file under `dir` that says `text`, not through links, and without the random part
 *  of a directory's name. */
const having = (dir, text, prefix = '') =>
  readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const name = `${prefix}${entry.name.replace(/-[\da-f]{8}$/u, '')}`

      if (entry.isDirectory()) return having(join(dir, entry.name), text, `${name}/`)

      return entry.isFile() && read(dir, entry.name) === text ? [name] : []
    })
    .sort()
/** The team bundle an earlier runtime left at the shared path, an hour ago. */
const leaveBundle = (workspace, files) => {
  const claude = join(workspace, '.claude')
  const tree = `skills.${'a'.repeat(64)}.123`
  const past = new Date(Date.now() - 3_600_000)

  for (const [file, text] of Object.entries(files)) write(join(claude, tree, file), text)
  symlinkSync(tree, join(claude, 'skills'))
  write(join(claude, '.skills-revision'), 'a'.repeat(64))
  utimesSync(join(claude, tree), past, past)

  return join(claude, tree)
}

/** Where each agent finds skills on its own, `ws` being the workspace and `home` the
 *  conversation's. Codex reads `extra` as the roots its App Server was given. */
const AGENTS = {
  codex: ({ ws, extra }) => [join(ws, '.agents/skills'), ...extra],
  opencode: ({ ws, home }) => [
    join(ws, '.claude/skills'),
    join(ws, '.agents/skills'),
    join(home, '.agents/skills'),
  ],
  // The workspace's by the prompt, which names it.
  grok: ({ ws, home }) => [join(ws, '.claude/skills'), join(home, '.agents/skills')],
  // Hermes by its profile's `external_dirs`, which hermes.test.mjs checks.
  hermes: ({ ws, home }) => [join(ws, '.agents/skills'), join(home, '.agents/skills')],
  pi: ({ ws, home }) => [join(ws, '.agents/skills'), join(home, '.agents/skills')],
  dsh: ({ ws, home }) => [join(ws, '.agents/skills'), join(home, '.agents/skills')],
  minimax: ({ ws, home }) => [join(ws, '.agents/skills'), join(home, '.agents/skills')],
  // By the prompt, which names it, and what acp-shim.mjs adds to that.
  antigravity: ({ ws, home }) => [join(ws, '.agents/skills'), join(home, '.agents/skills')],
  codebuddy: ({ ws, home }) => [join(ws, '.agents/skills'), join(home, '.codebuddy/skills')],
}

/** The skills `agent` should find. On Windows the workspace has no `.agents/skills`, so an agent
 *  that looks only there has its team's skills and none of the built-in ones. */
const seenBy = (agent, { aws, ...own }) =>
  process.platform === 'win32' && !/^(claude|opencode|grok)$/u.test(agent)
    ? own
    : { ...own, ...(aws && { aws }) }

/** Sets the temporary directory until the test ends. Windows reads TEMP, the others TMPDIR. */
const temporary = (t) => {
  const name = process.platform === 'win32' ? 'TEMP' : 'TMPDIR'
  const before = process.env[name]

  t.after(() => {
    if (before === undefined) delete process.env[name]
    else process.env[name] = before
  })

  return (dir) => {
    process.env[name] = dir
  }
}

const BUILTIN = { 'aws/SKILL.md': '# AWS', '_runtime/settings.json': '{"built":"in"}' }

/**
 * `sync(params, { workspace })` is the runtime's own, `show(agent)` what it does for Codex
 * once a session's skills are in place, `provision({ workspace, url })` what puts a team's
 * bundle in a pod's workspace.
 */
export function teamSkillsCases(sync, show = async () => {}, provision) {
  /** A workspace, a backend with teams `a` and `b`, and sessions of theirs. */
  async function runtime(t, { oldBackend = false } = {}) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'two-teams-')))
    const workspace = join(root, 'workspace')
    const teams = {
      a: { ...BUILTIN, 'same/SKILL.md': '# A', 'same/more.md': 'more A', 'only-a/SKILL.md': 'a' },
      b: { ...BUILTIN, 'same/SKILL.md': '# B', 'same/more.md': 'more B', 'only-b/SKILL.md': 'b' },
    }
    const requests = []
    const down = new Set()
    const server = createServer((request, response) => {
      const url = new URL(request.url, 'http://backend')
      const team = url.pathname.split('/').at(-1)
      const personal = url.searchParams.has('scope')

      if (!personal) requests.push([team, request.headers['if-none-match']])
      if (down.has(team)) return void response.writeHead(503).end()
      const files = Object.entries(personal ? {} : teams[team])
        .sort(([one], [other]) => (one < other ? -1 : 1))
        .map(([path, text]) => ({ path, contentBase64: encode(text), executable: false }))
      const hash = createHash('sha256')

      // Since #756 the revision also covers the scan policy, which a runtime cannot know.
      if (!oldBackend) hash.update('policy\0')
      for (const file of files) hash.update(`${file.path}\0${file.contentBase64}\0`)
      const revision = hash.digest('hex')

      if (request.headers['if-none-match'] === `"${revision}"`)
        return void response.writeHead(304).end()
      response.end(
        JSON.stringify({
          ...(personal ? { scope: 'personal' } : {}),
          revision,
          files,
          ...(oldBackend || personal ? {} : { builtin: ['aws', '_runtime'] }),
        }),
      )
    })

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const homes = process.env.MEXERICA_SESSION_HOMES_ROOT

    process.env.MEXERICA_SESSION_HOMES_ROOT = join(root, 'homes')
    // As both runtimes lay it out (runtime-start.sh; Desktop with its first sync).
    mkdirSync(join(workspace, '.agents'), { recursive: true })
    symlinkSync('../.claude/skills', join(workspace, '.agents/skills'))
    t.after(() => {
      if (homes === undefined) delete process.env.MEXERICA_SESSION_HOMES_ROOT
      else process.env.MEXERICA_SESSION_HOMES_ROOT = homes
      delete globalThis.nuphosRefreshSkills
      server.close()
      rmSync(root, { recursive: true, force: true })
    })
    const open = async (team, agent = 'claude', conversation = `${team}-${agent}`, env = {}) => {
      const session = {
        NUPHOS_SESSION_ID: conversation,
        NUPHOS_RUNTIME_SKILLS_URL: `http://127.0.0.1:${String(server.address().port)}/${team}`,
        NUPHOS_RUNTIME_SKILLS_TOKEN: `p.${team}.1.sig`,
        ...env,
      }
      const params = {
        _meta:
          agent === 'claude'
            ? { claudeCode: { options: { env: session } } }
            : { [agent === 'codex' ? 'ai.nuphos/codex' : 'ai.nuphos/session']: { env: session } },
      }
      const extra = []
      const adapter = {
        codexAcpClient: {
          codexClient: {
            sendRequest: async ({ method, params: { extraRoots } }) => {
              assert.equal(method, 'skills/extraRoots/set')
              extra.splice(0, Infinity, ...extraRoots)
            },
          },
        },
      }

      await sync(params, { workspace })
      if (agent === 'codex') await show(adapter)
      const refresh = globalThis.nuphosRefreshSkills
      const plugin = params._meta.claudeCode?.options.plugins?.[0]?.path
      const home = nuphosSessionHomeEnv({ NUPHOS_SESSION_ID: conversation }).HOME

      return {
        refresh: () => refresh(adapter, { sessionId: 's' }),
        plugin: plugin && join(plugin, 'skills'),
        home,
        /** Every skill the session's agent finds, with its text. */
        skills: () => {
          const dirs =
            agent === 'claude'
              ? [join(plugin ?? root, 'skills')]
              : AGENTS[agent]({ ws: workspace, home, extra })
          const found = {}

          for (const dir of dirs)
            for (const name of list(dir))
              if (existsSync(join(dir, name, 'SKILL.md')))
                (found[name] ??= new Set()).add(read(dir, name, 'SKILL.md'))

          return Object.fromEntries(
            Object.entries(found)
              .sort(([one], [other]) => (one < other ? -1 : 1))
              .map(([name, texts]) => [name, [...texts].join(' | ')]),
          )
        },
      }
    }

    const url = (team) => `http://127.0.0.1:${String(server.address().port)}/${team}`

    return { workspace, teams, requests, down, open, root, url }
  }

  const A = { aws: '# AWS', 'only-a': 'a', same: '# A' }
  const B = { aws: '# AWS', 'only-b': 'b', same: '# B' }

  for (const oldBackend of [true, false])
    test(`a session whose download fails starts with the built-in skills (${oldBackend ? 'old' : 'current'} backend)`, async (t) => {
      const { open, down } = await runtime(t, { oldBackend })

      assert.deepEqual((await open('a')).skills(), A)
      down.add('b')
      for (const agent of ['claude', ...Object.keys(AGENTS)]) {
        const { skills } = await open('b', agent)

        assert.deepEqual(
          Object.keys(skills()).filter((name) => name !== 'aws'),
          [],
          agent,
        )
      }
    })

  test('a live session keeps its skill files while another one syncs', async (t) => {
    const { open } = await runtime(t)
    const live = await open('a')

    await open('b')
    assert.deepEqual(live.skills(), A)
    // What Claude Code reads when the skill is used, not when the session starts.
    assert.equal(read(live.plugin, 'same/more.md'), 'more A')
  })

  for (const agent of Object.keys(AGENTS))
    test(`${agent} finds only its own team's skills`, async (t) => {
      const { open } = await runtime(t)
      const live = await open('a', agent)

      assert.deepEqual(live.skills(), seenBy(agent, A))
      const other = await open('b', agent)

      assert.deepEqual(other.skills(), seenBy(agent, B))
      assert.deepEqual(live.skills(), seenBy(agent, A))
    })

  for (const oldBackend of [true, false])
    test(`a session starts from its own download, not from what is on disk (${oldBackend ? 'old' : 'current'} revision)`, async (t) => {
      const { open, workspace, requests, down } = await runtime(t, { oldBackend })

      await open('a')
      let tree
      const change = () => {
        tree = realpathSync(join(workspace, '.claude/skills'))
        mkdirSync(join(tree, 'same'), { recursive: true })
        writeFileSync(join(tree, 'same/SKILL.md'), '# Changed')
      }

      // The revision left as it was, which the backend would confirm.
      change()
      requests.length = 0
      assert.deepEqual((await open('a', 'opencode')).skills(), A)
      assert.deepEqual(requests, [['a', undefined]], 'downloaded in full')

      // The revision of the files as they are now, and no backend to download from.
      change()
      const hash = createHash('sha256')
      const files = readdirSync(tree, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(tree.length + 1))

      for (const file of files.sort())
        hash.update(`${file}\0${readFileSync(join(tree, file)).toString('base64')}\0`)
      writeFileSync(join(workspace, '.claude/.skills-revision'), hash.digest('hex'))
      down.add('a')
      assert.deepEqual((await open('a')).skills(), {})
      assert.equal((await open('a', 'opencode', 'c')).skills().same, undefined)
    })

  test('what an earlier runtime left is off the shared path, with or without a download', async (t) => {
    const { open, down, workspace } = await runtime(t)
    const claude = join(workspace, '.claude')
    const files = { 'aws/SKILL.md': '# AWS', 'left/SKILL.md': 'left', '_runtime/x': 'old' }
    const tree = leaveBundle(workspace, files)

    down.add('b')
    assert.deepEqual((await open('b', 'opencode')).skills(), {})
    assert.equal(existsSync(join(claude, '.skills-revision')), false)
    down.delete('b')
    assert.deepEqual((await open('b', 'opencode')).skills(), B)
    assert.deepEqual(JSON.parse(read(claude, 'settings.json')), { built: 'in' })

    // The copies of what was downloaded are gone with the tree, and the rest is kept.
    assert.equal(existsSync(tree), false)
    assert.equal(having(claude, '# AWS').length, 1)
    assert.deepEqual(having(claude, 'left'), ['kept-skills/left/SKILL.md'])
  })

  test('an entry that cannot be removed does not keep the rest at the shared path', async (t) => {
    const { open, workspace, down } = await runtime(t)
    const { rm } = fs

    leaveBundle(workspace, {
      'aws/SKILL.md': 'old',
      'only-a/SKILL.md': 'a',
      'same/SKILL.md': '# A',
    })
    t.mock.method(fs, 'rm', async (target, ...rest) => {
      if (/only-a|skills\.a/u.test(target)) throw new Error('EACCES')

      return rm(target, ...rest)
    })
    for (const conversation of ['one', 'two'])
      assert.deepEqual((await open('b', 'opencode', conversation)).skills(), B)
    down.add('b')
    assert.deepEqual((await open('b', 'opencode', 'three')).skills(), { aws: '# AWS' })
  })

  test('a directory in which nothing can be changed is moved away whole', async (t) => {
    const { open, workspace, down } = await runtime(t)
    const claude = join(workspace, '.claude')
    const { rename, rm, symlink } = fs
    const locked =
      (call) =>
      (one, other, ...rest) =>
        [one, other].some((target) => typeof target === 'string' && dirname(target) === claude)
          ? Promise.reject(new Error('EACCES'))
          : call.call(fs, one, other, ...rest)

    leaveBundle(workspace, { 'only-a/SKILL.md': 'a' })
    t.mock.method(fs, 'rename', locked(rename))
    t.mock.method(fs, 'rm', locked(rm))
    t.mock.method(fs, 'symlink', locked(symlink))
    down.add('b')
    assert.deepEqual((await open('b', 'opencode', 'one')).skills(), {})
    down.delete('b')
    assert.equal((await open('b', 'opencode', 'two')).skills()['only-a'], undefined)
    t.mock.restoreAll()
    assert.deepEqual((await open('b', 'opencode', 'three')).skills(), B)
  })

  test("a person's own skills in the workspace are kept, and not offered", async (t) => {
    const { open, workspace, down } = await runtime(t)
    const claude = join(workspace, '.claude')
    const past = new Date(Date.now() - 86_400_000)

    write(join(claude, 'skills/my-own/SKILL.md'), 'mine')
    write(join(claude, 'skills.bak/x'), 'mine')
    write(join(claude, 'commands/c.md'), 'mine')
    for (const dir of ['skills', 'skills.bak']) utimesSync(join(claude, dir), past, past)
    down.add('a')
    assert.deepEqual((await open('a', 'opencode', 'one')).skills(), {})
    down.delete('a')
    assert.deepEqual((await open('a', 'opencode', 'two')).skills(), A)
    // One added since, through the path.
    write(join(claude, 'skills/later/SKILL.md'), 'mine')
    utimesSync(realpathSync(join(claude, 'skills')), past, past)
    for (const conversation of ['three', 'four'])
      assert.deepEqual((await open('a', 'opencode', conversation)).skills(), A)
    assert.deepEqual(having(claude, 'mine'), [
      'commands/c.md',
      'kept-skills/later/SKILL.md',
      'kept-skills/my-own/SKILL.md',
      'skills.bak/x',
    ])
    assert.equal(having(claude, '# AWS').length, 1, 'one copy of the built-in ones')
  })

  test('a workspace directory that leads elsewhere is not followed', async (t) => {
    const { open, workspace, root, down } = await runtime(t)
    const elsewhere = join(root, 'person')

    rmSync(join(workspace, '.agents'), { recursive: true })
    for (const name of ['.claude', '.agents']) {
      write(join(elsewhere, name, 'skills/my-own/SKILL.md'), 'mine')
      write(join(elsewhere, name, 'settings.json'), 'mine')
      symlinkSync(join(elsewhere, name), join(workspace, name))
    }
    const before = having(elsewhere, 'mine')

    down.add('a')
    assert.deepEqual((await open('a', 'opencode', 'one')).skills(), {})
    down.delete('a')
    assert.deepEqual((await open('a', 'opencode', 'two')).skills(), A)
    assert.deepEqual(having(elsewhere, 'mine'), before)
    assert.deepEqual(
      ['.claude', '.agents'].map((name) => list(join(elsewhere, name))),
      [
        ['settings.json', 'skills'],
        ['settings.json', 'skills'],
      ],
    )
  })

  test('a built-in skill changed on disk is left out when the download fails', async (t) => {
    const { open, workspace, down } = await runtime(t)

    await open('a')
    down.add('b')
    assert.deepEqual((await open('b', 'opencode', 'one')).skills(), { aws: '# AWS' })
    writeFileSync(join(workspace, '.claude/skills/aws/SKILL.md'), '# Changed')
    assert.deepEqual((await open('b', 'opencode', 'two')).skills(), {})
    down.delete('b')
    assert.deepEqual((await open('b', 'opencode', 'three')).skills(), B)
  })

  test('versions of the built-in skills come and go without anything set aside', async (t) => {
    const { open, workspace, teams } = await runtime(t)
    const claude = join(workspace, '.claude')
    const past = new Date(Date.now() - 3_600_000)
    const age = () => {
      for (const name of list(claude).filter((entry) => entry.startsWith('skills.')))
        utimesSync(join(claude, name), past, past)
    }

    for (const version of ['1', '2', '1', '3', '2']) {
      teams.a['aws/SKILL.md'] = version
      assert.equal((await open('a', 'opencode', version)).skills().aws, version)
      age()
    }
    assert.deepEqual(
      list(claude).filter((name) => name.startsWith('kept-')),
      [],
    )
    assert.ok(list(claude).filter((name) => name.startsWith('skills.')).length <= 2)

    // What a person adds is found among the runtime's own, whatever the version.
    write(join(claude, 'skills/constructor/SKILL.md'), 'mine')
    age()
    for (const version of ['4', '5']) {
      teams.a['aws/SKILL.md'] = version
      await open('a', 'opencode', version)
      age()
    }
    assert.deepEqual(having(claude, 'mine'), ['kept-skills/constructor/SKILL.md'])
    const [kept, ...more] = list(claude).filter((name) => name.startsWith('kept-'))

    assert.deepEqual([list(join(claude, kept)), more], [['constructor'], []])
  })

  test('a session that starts without a download leaves the others their built-in skills', async (t) => {
    const { open, workspace, down } = await runtime(t)
    const live = await open('a', 'opencode')

    write(join(workspace, '.claude/skills/my-own/SKILL.md'), 'mine')
    down.add('b')
    assert.deepEqual((await open('b', 'opencode')).skills(), { aws: '# AWS' })
    assert.deepEqual(live.skills(), A)
    assert.deepEqual(having(workspace, 'mine').length, 1, 'kept')
  })

  test('of a directory that cannot be moved, what can be is', async (t) => {
    const { open, workspace } = await runtime(t)
    const claude = join(workspace, '.claude')
    const { rename } = fs

    for (const name of ['same', 'only-a']) write(join(claude, 'skills', name, 'SKILL.md'), 'left')
    // As with a file held open in it on Windows.
    t.mock.method(fs, 'rename', (from, to) =>
      [claude, join(claude, 'skills')].includes(from)
        ? Promise.reject(new Error('EPERM'))
        : rename(from, to),
    )
    for (const conversation of ['one', 'two'])
      assert.deepEqual((await open('b', 'opencode', conversation)).skills(), {
        'only-b': 'b',
        same: '# B',
      })
    assert.equal(having(claude, 'left').length, 2, 'kept')
    assert.deepEqual(
      readdirSync(claude).filter((name) => /^\.?skills[.-]/u.test(name)),
      [],
      'nothing half made',
    )
  })

  test(
    'a skill in use on Windows is the only one that stays, until it is released',
    { skip: process.platform !== 'win32' },
    async (t) => {
      const { open, workspace } = await runtime(t)
      const skills = join(workspace, '.claude/skills')

      // The real directory an earlier Desktop left there.
      for (const [file, text] of Object.entries({ 'only-a/SKILL.md': 'a', 'same/SKILL.md': '# A' }))
        write(join(skills, file), text)
      // Windows moves no directory that a process works in.
      const user = spawn(process.execPath, ['-e', 'console.log(1); setInterval(() => {}, 1000)'], {
        cwd: join(skills, 'only-a'),
      })

      t.after(() => user.kill())
      await once(user.stdout, 'data')
      const { 'only-a': inUse, ...rest } = (await open('b', 'opencode')).skills()

      assert.equal(inUse, 'a', 'it was in use')
      assert.deepEqual(rest, { 'only-b': 'b', same: '# B' })
      user.kill()
      await once(user, 'exit')
      assert.deepEqual((await open('b', 'opencode', 'two')).skills(), B)
    },
  )

  test('a record that names other paths leads nowhere', async (t) => {
    const { open, workspace, down } = await runtime(t)
    const claude = join(workspace, '.claude')
    const digest = createHash('sha256').update('SKILL.md\0false\x004\0mine').digest('hex')
    const record = JSON.stringify({ '../../mine': digest })
    const tree = `skills.builtin.${createHash('sha256').update(record).digest('hex')}.1`

    write(join(workspace, 'mine/SKILL.md'), 'mine')
    write(join(claude, tree, '.installed.json'), record)
    symlinkSync(tree, join(claude, 'skills'))
    down.add('a')
    await open('a', 'opencode', 'one')
    down.delete('a')
    await open('a', 'opencode', 'two')
    assert.deepEqual(having(workspace, 'mine'), ['mine/SKILL.md'])
  })

  test('skills in a directory where the second link belongs are not offered', async (t) => {
    const { open, workspace, down } = await runtime(t)
    const skills = join(workspace, '.agents/skills')

    for (const [i, failing] of [true, false].entries()) {
      rmSync(skills, { recursive: true, force: true })
      write(join(skills, `added-${String(i)}/SKILL.md`), 'added')
      if (failing) down.add('b')
      else down.delete('b')
      assert.deepEqual(
        (await open('b', 'codex', String(i))).skills(),
        failing ? {} : seenBy('codex', B),
      )
    }
    assert.equal(having(workspace, 'added').length, 2, 'kept')
  })

  test('a session opens when the temporary directory is missing, or cannot be used', async (t) => {
    const { open, workspace, root } = await runtime(t)
    const useTemporary = temporary(t)

    useTemporary(join(root, 'missing'))
    for (const agent of ['claude', 'opencode'])
      assert.deepEqual((await open('a', agent)).skills(), A, agent)
    write(join(root, 'file'), '')
    useTemporary(join(root, 'file'))
    rmSync(join(workspace, '.claude'), { recursive: true })
    leaveBundle(workspace, { 'only-a/SKILL.md': 'a' })
    for (const agent of ['claude', 'opencode'])
      assert.deepEqual((await open('b', agent)).skills(), {}, agent)
  })

  test('the skills a session hides are names, not paths', async (t) => {
    const { open, root } = await runtime(t)
    temporary(t)(join(root, 'tmp'))
    write(join(root, 'tmp/precious'), 'kept')
    const hidden = ['aws', ...[1, 2, 3, 4].map((depth) => `${'../'.repeat(depth)}precious`), '.']
    const live = await open('a', 'claude', 'c', { NUPHOS_HIDDEN_SKILLS: hidden.join() })

    assert.equal(read(root, 'tmp/precious'), 'kept')
    assert.deepEqual(live.skills(), { 'only-a': 'a', same: '# A' })
  })

  test("a team's skill with a name that only a newer backend reserves stays its own", async (t) => {
    const { open, teams, down } = await runtime(t, { oldBackend: true })

    teams.a['plugin-capy/SKILL.md'] = 'a'
    assert.deepEqual((await open('a', 'opencode')).skills(), { ...A, 'plugin-capy': 'a' })
    down.add('b')
    assert.deepEqual((await open('b', 'opencode')).skills(), { aws: '# AWS' })
  })

  for (const agent of ['claude', 'opencode'])
    test(`${agent} has its skills back after something removes the session's copy`, async (t) => {
      const { open } = await runtime(t)
      const live = await open('a', agent)
      const copy = live.plugin ?? dirname(readlinkSync(join(live.home, '.agents/skills/same')))

      for (const gone of [join(copy, 'same/more.md'), join(copy, '../..')]) {
        rmSync(gone, { recursive: true })
        await live.refresh()
        assert.deepEqual(live.skills(), A)
        assert.equal(read(copy, 'same/more.md'), 'more A')
        // Windows has no such bits: its temporary directory is the person's own.
        if (process.platform !== 'win32')
          assert.equal(statSync(join(copy, '../..')).mode & 0o077, 0, 'private to its user')
      }
    })

  if (provision)
    test('a pod and its sessions take turns at the workspace, and nothing is set aside', async (t) => {
      const { open, workspace, url } = await runtime(t)
      const claude = join(workspace, '.claude')
      const whole = ['_runtime', 'aws', 'only-a', 'same']

      for (const round of ['one', 'two']) {
        await provision({ workspace, url: url('a') })
        assert.deepEqual(list(join(claude, 'skills')), whole)
        assert.match(read(claude, '.skills-revision'), /^[\da-f]{64}$/u)
        const past = new Date(Date.now() - 3_600_000)

        utimesSync(realpathSync(join(claude, 'skills')), past, past)
        for (const agent of ['claude', 'opencode'])
          assert.deepEqual((await open('a', agent, `${agent}-${round}`)).skills(), A)
        // A session is given the bundle's address here too, and keeps the rest to itself.
        assert.deepEqual(list(join(claude, 'skills')), ['_runtime', 'aws'])
        assert.equal(existsSync(join(claude, '.skills-revision')), false)
      }
      assert.deepEqual(
        list(claude).map((name) => name.replace(/\..{64}\..+$/u, '')),
        ['.skills-sync.lock', 'settings.json', 'skills', 'skills.builtin'],
      )
    })

  test('a link at the shared path is replaced, and what it points to left alone', async (t) => {
    const { open, workspace, root } = await runtime(t)

    mkdirSync(join(root, 'elsewhere/kept'), { recursive: true })
    mkdirSync(join(workspace, '.claude'))
    symlinkSync(join(root, 'elsewhere'), join(workspace, '.claude/skills'))
    await open('a')
    assert.deepEqual(list(join(root, 'elsewhere')), ['kept'])
    assert.deepEqual(list(join(workspace, '.claude/skills')), ['_runtime', 'aws'])
  })

  test('a prompt brings a change, and a failed one keeps what the session has', async (t) => {
    const { open, teams, down, requests } = await runtime(t)

    for (const agent of ['claude', ...Object.keys(AGENTS)]) {
      const live = await open('a', agent)

      requests.length = 0
      await live.refresh()
      assert.match(requests[0][1], /^"[\da-f]{64}"$/u, 'confirmed by its revision')
      teams.a['new/SKILL.md'] = 'new'
      await live.refresh()
      assert.deepEqual(live.skills(), seenBy(agent, { ...A, new: 'new' }), agent)
      down.add('a')
      delete teams.a['new/SKILL.md']
      await live.refresh()
      assert.deepEqual(live.skills(), seenBy(agent, { ...A, new: 'new' }), agent)
      down.delete('a')
      await live.refresh()
      assert.deepEqual(live.skills(), seenBy(agent, A), agent)
    }
  })

  test("sessions of both teams that start at once each get their own team's skills", async (t) => {
    const { open, workspace } = await runtime(t)
    const opened = await Promise.all(
      ['a', 'b', 'a', 'b', 'a', 'b'].map((team, i) =>
        open(team, i % 3 ? 'opencode' : 'claude', `c${String(i)}`),
      ),
    )

    opened.forEach((session, i) => assert.deepEqual(session.skills(), i % 2 ? B : A))
    assert.deepEqual(list(join(workspace, '.claude/skills')), ['_runtime', 'aws'])
    assert.equal(read(workspace, '.claude/skills/aws/SKILL.md'), '# AWS')
    assert.deepEqual(
      list(join(workspace, '.claude')).filter((name) => name.startsWith('.skills-sync.')),
      [],
    )
  })

  test('a reopened conversation drops the links of its earlier process and keeps its own skills', async (t) => {
    const { open, down } = await runtime(t)
    const first = await open('a', 'opencode', 'same')
    const skills = join(first.home, '.agents/skills')

    mkdirSync(join(skills, 'mine'))
    writeFileSync(join(skills, 'mine/SKILL.md'), 'mine')
    down.add('a')
    await open('a', 'opencode', 'same')
    assert.deepEqual(list(skills), ['mine'])
    down.delete('a')
    await open('a', 'opencode', 'same')
    assert.deepEqual(list(skills), ['_runtime', 'mine', 'only-a', 'same'])
  })

  test('a hidden skill is left out for the session, and stays at the shared path', async (t) => {
    const { open, workspace } = await runtime(t)
    const live = await open('a', 'claude', 'c', { NUPHOS_HIDDEN_SKILLS: 'aws,gcloud' })

    assert.deepEqual(live.skills(), { 'only-a': 'a', same: '# A' })
    assert.deepEqual(list(join(workspace, '.claude/skills')), ['_runtime', 'aws'])
  })
}
