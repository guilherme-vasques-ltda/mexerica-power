import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openCodeInstall } from './opencode-move-files.ts'
import { OpenCodeMove } from './opencode-move.ts'

const posix = { skip: process.platform === 'win32' && 'the stand-ins are shell scripts' }
const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  chmodSync(file, 0o755)
}
const program = (version: string) => `#!/bin/sh\necho ${version}\n`

/** A npm folder with OpenCode 1, and a `npm` that installs `next` into the prefix it is given. */
function setup(next = program('opencode v2.7.0'), had = false) {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'opencode-move-')))
  const bin = path.join(root, 'bin')
  const command = path.join(bin, 'opencode')
  const modules = path.join(root, 'lib', 'node_modules')
  const made = path.join(root, 'made')

  write(path.join(modules, 'opencode-ai', 'bin', 'opencode.exe'), program('1.19.6'))
  mkdirSync(bin)
  symlinkSync('../lib/node_modules/opencode-ai/bin/opencode.exe', command)
  if (had) {
    write(path.join(modules, '@opencode', 'cli', 'bin', 'opencode.exe'), program('opencode v2.0.0'))
    symlinkSync('../lib/node_modules/@opencode/cli/bin/opencode.exe', path.join(bin, 'opencode2'))
  }
  write(path.join(made, 'lib', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe'), next)
  mkdirSync(path.join(made, 'bin'))
  for (const name of ['opencode', 'opencode2'])
    symlinkSync('../lib/node_modules/@opencode/cli/bin/opencode.exe', path.join(made, 'bin', name))
  write(
    path.join(root, 'tools', 'npm'),
    `#!/bin/sh\n[ -n "$OFFLINE" ] && { echo "npm error code ENOTFOUND" >&2; exit 1; }\ncp -R "${made}/." "$4"\n`,
  )
  const env: NodeJS.ProcessEnv = {
    HOME: root,
    PATH: `${path.join(root, 'tools')}:${bin}:/usr/bin:/bin`,
  }
  const log: string[] = []
  const control = { version: () => version(), free: [true], note: path.join(root, 'note.json') }
  const version = () => /\d[\d.]*/u.exec(execFileSync(command, { encoding: 'utf8' }))?.[0]
  const move = new OpenCodeMove({
    note: () => control.note,
    env: () => Promise.resolve(env),
    locate: () => Promise.resolve(command),
    version: () => Promise.resolve(control.version()),
    idle: () => {
      log.push('idle')

      return Promise.resolve()
    },
    hold: async (work) => {
      const free = control.free.shift() ?? true

      if (free) await work()

      return free
    },
    restart: () => {
      log.push(`restart on ${version() ?? ''}`)

      return Promise.resolve()
    },
    changed: () => log.push(move.state() ?? 'ended'),
  })
  const tree = () => ({
    version: version(),
    bin: Object.fromEntries(
      readdirSync(bin).map((name) => [name, readlinkSync(path.join(bin, name))]),
    ),
    old: existsSync(path.join(modules, 'opencode-ai')),
    next: existsSync(path.join(modules, '@opencode', 'cli')),
    left: existsSync(path.join(root, '.mexerica-opencode-2')) || existsSync(control.note),
  })

  return { root, command, modules, env, log, control, move, tree }
}

test('OpenCode 2 takes the place of 1, once the reply in progress ended', posix, async () => {
  const { move, tree, log, control } = setup()

  control.free = [false, true]
  await Promise.all([move.start(), move.start()])
  const now = tree()

  assert.equal(now.version, '2.7.0')
  assert.deepEqual([now.old, now.next, now.left], [false, true, false])
  assert.deepEqual(log, [
    'moving',
    'waiting',
    'idle',
    'moving',
    'waiting',
    'idle',
    'moving',
    'restart on 2.7.0',
    'ended',
  ])
})

for (const had of [false, true])
  for (const [name, next, change] of [
    ['the download fails', undefined, { offline: true }],
    ['what came is not OpenCode 2', program('1.20.0'), {}],
    ['what came does not run', '#!/bin/sh\nexit 1\n', {}],
    ['another copy is still the one in use', undefined, { version: '1.19.6' }],
  ] as const)
    test(
      `OpenCode 1 stays as it was when ${name}${had ? ', beside an OpenCode 2' : ''}`,
      posix,
      async () => {
        const { move, tree, env, control, log } = setup(next, had)
        const before = tree()

        if ('offline' in change) env.OFFLINE = '1'
        if ('version' in change) control.version = () => change.version
        await assert.rejects(move.start())
        assert.deepEqual(tree(), before)
        assert.ok(!log.some((line) => line.startsWith('restart')))
      },
    )

/** What is on disk when the app closes at each write of the swap, kept by copying the folder there. */
for (const had of [false, true])
  test(
    `an app closed at any point has one whole OpenCode when it opens again (${String(had)})`,
    posix,
    async () => {
      const { move, root, tree, control } = setup(undefined, had)
      const before = tree()
      const shots: string[] = []
      const fsp = await import('node:fs/promises')
      const shoot = () => {
        const shot = `${root}-shot-${String(shots.length)}`

        cpSync(root, shot, { recursive: true, verbatimSymlinks: true })
        shots.push(shot)
      }
      const { rename } = fsp.default

      fsp.default.rename = async (from, to) => {
        shoot()
        await rename(from, to)
        shoot()
      }
      const { syncBuiltinESMExports } = await import('node:module')

      syncBuiltinESMExports()
      try {
        await move.start()
      } finally {
        fsp.default.rename = rename
        syncBuiltinESMExports()
      }
      const after = tree()

      assert.equal(after.version, '2.7.0')
      assert.ok(shots.length > 10)
      const moved = { ...control }
      const seen = new Set<string | undefined>()

      for (const shot of shots) {
        // The app opens again with the folder as it was then.
        execFileSync('/bin/sh', ['-c', 'rm -rf "$1" && cp -a "$2" "$1"', 'sh', root, shot])
        await move.recover()
        // Closed again right after, or while it cleaned: the same answer.
        await move.recover()
        const now = tree()

        seen.add(now.version)
        assert.deepEqual(now, now.version === '2.7.0' ? after : before, shot)
      }
      assert.deepEqual([...seen], ['1.19.6', '2.7.0'])
      assert.ok(moved.note)
    },
  )

/** Runs `work` with the new package held open, as Windows refuses to move it; `cut` stops its copy halfway. */
async function held(cut: boolean, work: () => Promise<void>) {
  const fsp = (await import('node:fs/promises')).default
  const { syncBuiltinESMExports } = await import('node:module')
  const { rename, cp } = fsp

  fsp.rename = async (from, to) => {
    if (String(from).endsWith(path.join('new', 'lib', 'node_modules', '@opencode', 'cli')))
      throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' })
    await rename(from, to)
  }
  fsp.cp = async (from, to, options) => {
    if (!cut) return cp(from, to, options)
    mkdirSync(path.join(String(to), 'bin'), { recursive: true })
    throw new Error('no space left')
  }
  syncBuiltinESMExports()
  try {
    await work()
  } finally {
    Object.assign(fsp, { rename, cp })
    syncBuiltinESMExports()
  }
}

for (const had of [false, true])
  test(`a new package that cannot be moved is copied (${String(had)})`, posix, async () => {
    const { move, tree } = setup(undefined, had)
    const before = tree()

    await held(true, () => assert.rejects(move.start(), /no space left/u))
    assert.deepEqual(tree(), before)
    await held(false, () => move.start())
    const now = tree()

    assert.deepEqual([now.version, now.old, now.next, now.left], ['2.7.0', false, true, false])
  })

test('only an OpenCode the app can put back is offered', posix, () => {
  const { root, command, env } = setup()

  assert.deepEqual(openCodeInstall(command, env), {
    kind: 'npm',
    root,
    bin: path.join(root, 'bin'),
    modules: path.join(root, 'lib', 'node_modules'),
  })
  write(path.join(root, '.opencode', 'bin', 'opencode'), program('1.19.6'))
  assert.deepEqual(openCodeInstall(path.join(root, '.opencode', 'bin', 'opencode'), env), {
    kind: 'script',
    root: path.join(root, '.opencode'),
  })
  for (const target of [
    'Cellar/opencode/1.19.6/bin/opencode',
    '.bun/install/global/node_modules/opencode-ai/bin/opencode.exe',
  ]) {
    const link = path.join(root, 'other', String(target.length), 'opencode')

    write(path.join(root, target), program('1.19.6'))
    mkdirSync(path.dirname(link), { recursive: true })
    symlinkSync(path.join(root, target), link)
    assert.equal(openCodeInstall(link, env), undefined, target)
  }
  assert.equal(openCodeInstall(path.join(root, 'missing'), env), undefined)
})
