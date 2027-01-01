import assert from 'node:assert/strict'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  homebrewOnly,
  onlyOwnerWrites,
  probeCwd,
  probeEnv,
  probeProgram,
  probeVersion,
  trustedDir,
  trustedFile,
} from './engine-probe.ts'

const posix = process.platform !== 'win32'

function tempHome(t: { after: (fn: () => void) => void }) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'mexerica-probe-'))

  chmodSync(home, 0o700)
  t.after(() => rmSync(home, { recursive: true, force: true }))

  return home
}

/** A fake program that writes down the environment it got and prints a version. */
function fakeProgram(dir: string, name: string, record: string) {
  const file = path.join(dir, name)

  mkdirSync(dir, { recursive: true, mode: 0o755 })
  writeFileSync(
    file,
    `#!/bin/sh\n/usr/bin/env > "${record}"\n/bin/pwd >> "${record}"\necho "${name} 1.2.3"\n`,
    { mode: 0o755 },
  )

  return file
}

test('the look keeps where to find things and drops every other variable', () => {
  const env = probeEnv(
    {
      PATH: '/usr/bin',
      HOME: '/home/fake',
      LANG: 'pt_BR.UTF-8',
      OPENAI_API_KEY: 'fake-key',
      ANTHROPIC_API_KEY: 'fake-key',
      GITHUB_TOKEN: 'fake-token',
      AWS_SECRET_ACCESS_KEY: 'fake-secret',
      NPM_TOKEN: 'fake-token',
      SSH_AUTH_SOCK: '/run/fake/agent',
    },
    'linux',
  )

  assert.deepEqual(Object.keys(env).sort(), ['HOME', 'LANG', 'PATH'])
})

test(
  'PATH keeps only absolute folders: relative ones, "." and empty entries go',
  {
    skip: !posix,
  },
  (t) => {
    const home = tempHome(t)
    const bin = path.join(home, 'bin')

    mkdirSync(bin, { mode: 0o755 })
    const env = probeEnv({ PATH: ['.', '', 'node_modules/.bin', 'bin', bin].join(':') }, 'linux')

    assert.equal(env.PATH, bin)
  },
)

test('a folder or program others can write to is not trusted', { skip: !posix }, (t) => {
  const home = tempHome(t)
  const shared = path.join(home, 'shared')
  const own = path.join(home, 'own')

  mkdirSync(shared)
  chmodSync(shared, 0o777)
  mkdirSync(own, { mode: 0o755 })
  const loose = path.join(own, 'loose')

  writeFileSync(loose, '', { mode: 0o755 })
  chmodSync(loose, 0o777)
  assert.equal(trustedDir(shared), false)
  assert.equal(trustedDir(own), true)
  assert.equal(trustedDir('relative/dir'), false)
  assert.equal(trustedFile(loose), false)
  assert.equal(trustedFile('codex'), false)
  assert.equal(probeEnv({ PATH: `${shared}:${own}` }, 'linux').PATH, own)
})

test('Windows keeps absolute folders and its own variable names', () => {
  const env = probeEnv(
    {
      Path: 'C:\\Tools;.\\bin;relative',
      USERPROFILE: 'C:\\Users\\fake',
      SystemRoot: 'C:\\Windows',
      OPENAI_API_KEY: 'fake-key',
    },
    'win32',
  )

  assert.deepEqual(env, {
    USERPROFILE: 'C:\\Users\\fake',
    SystemRoot: 'C:\\Windows',
    Path: 'C:\\Tools',
  })
})

test(
  'reading a version runs the program with no secret in its environment',
  {
    skip: !posix,
  },
  async (t) => {
    const home = tempHome(t)
    const record = path.join(home, 'env.txt')

    fakeProgram(path.join(home, '.local', 'bin'), 'codex', record)
    const version = await probeVersion('codex', {
      HOME: home,
      PATH: '',
      OPENAI_API_KEY: 'fake-key-should-not-reach',
      GITHUB_TOKEN: 'fake-token-should-not-reach',
    })

    assert.equal(version, '1.2.3')
    const seen = readFileSync(record, 'utf8')

    assert.doesNotMatch(seen, /should-not-reach|OPENAI_API_KEY|GITHUB_TOKEN/)
    assert.match(seen, new RegExp(`HOME=${home}`))
    assert.match(seen, new RegExp(`^${home}$`, 'm'), 'it runs from the home folder')
  },
)

test('a folder its group can write to is not trusted either', { skip: !posix }, (t) => {
  const home = tempHome(t)
  const team = path.join(home, 'team')

  mkdirSync(team)
  chmodSync(team, 0o775)
  assert.equal(trustedDir(team), false)
})

test(
  'a look runs from the home folder, or the temp folder when home is not trusted',
  { skip: !posix },
  (t) => {
    const home = tempHome(t)

    assert.equal(probeCwd({ HOME: home }), home)
    assert.equal(probeCwd({ HOME: 'relative' }), os.tmpdir())
    assert.equal(probeCwd({}), os.tmpdir())
  },
)

test(
  'a program in a folder others can write to is neither listed nor run',
  {
    skip: !posix,
  },
  async (t) => {
    const home = tempHome(t)
    const shared = path.join(home, 'shared')
    const record = path.join(home, 'ran.txt')

    mkdirSync(shared)
    fakeProgram(shared, 'mcode', record)
    chmodSync(shared, 0o777)
    const env = { HOME: home, PATH: shared }

    assert.equal(await probeProgram('minimax', env), null)
    assert.equal(await probeVersion('minimax', env), undefined)
    assert.throws(() => readFileSync(record), /ENOENT/)
  },
)

test(
  'a relative PATH entry is never searched, even when a program sits there',
  {
    skip: !posix,
  },
  async (t) => {
    const home = tempHome(t)
    const record = path.join(home, 'ran.txt')
    const cwd = process.cwd()

    fakeProgram(path.join(home, 'rel'), 'mcode', record)
    process.chdir(home)
    t.after(() => process.chdir(cwd))

    assert.equal(
      await probeProgram('minimax', { HOME: path.join(home, 'none'), PATH: 'rel' }),
      null,
    )
    assert.throws(() => readFileSync(record), /ENOENT/)
  },
)

test("a program in Homebrew's folder is named on a Mac, without being run", () => {
  const at = (file: string | null, platform: NodeJS.Platform = 'darwin') =>
    homebrewOnly('codex', {}, platform, () => file)

  assert.equal(at('/opt/homebrew/bin/codex-not-here'), true)
  assert.equal(at('/Users/ana/.local/bin/codex'), false)
  assert.equal(at('/opt/homebrew/bin/codex-not-here', 'linux'), false)
  assert.equal(at(null), false)
})

test("only the Mac's administrators may write in Homebrew's folder", { skip: !posix }, () => {
  const uid = process.getuid?.() ?? 0
  const at = (real: string, mode: number, gid: number, owner = uid, platform = 'darwin') =>
    onlyOwnerWrites(real, { mode, gid, uid: owner }, platform as NodeJS.Platform)

  assert.equal(at('/opt/homebrew/bin', 0o775, 80), true)
  assert.equal(at('/opt/homebrew', 0o775, 80, 0), true)
  assert.equal(at('/opt/homebrew/bin', 0o775, 20), false)
  assert.equal(at('/opt/homebrew/bin', 0o777, 80), false)
  assert.equal(at('/opt/homebrew/bin', 0o775, 80, uid + 1), false)
  assert.equal(at('/usr/local/bin', 0o775, 80), false)
  assert.equal(at('/opt/homebrew-other/bin', 0o775, 80), false)
  assert.equal(at('/opt/homebrew/bin', 0o775, 80, uid, 'linux'), false)
  assert.equal(at('/Users/ana/bin', 0o755, 20), true)
})

test('a link is checked where it leads', { skip: !posix }, (t) => {
  const home = tempHome(t)
  const own = path.join(home, 'own')
  const shared = path.join(home, 'shared')
  const good = path.join(home, 'good')

  for (const dir of [own, shared, good]) mkdirSync(dir, { mode: 0o755 })
  writeFileSync(path.join(shared, 'codex'), '', { mode: 0o755 })
  writeFileSync(path.join(good, 'codex'), '', { mode: 0o755 })
  symlinkSync(path.join(shared, 'codex'), path.join(own, 'codex'))
  symlinkSync(path.join(good, 'codex'), path.join(own, 'fine'))
  chmodSync(shared, 0o777)
  assert.equal(trustedFile(path.join(own, 'codex')), false)
  assert.equal(trustedFile(path.join(own, 'fine')), true)
  symlinkSync(path.join(good, 'codex'), path.join(shared, 'middle'))
  symlinkSync(path.join(shared, 'middle'), path.join(own, 'twice'))
  assert.equal(trustedFile(path.join(own, 'twice')), false)
})
