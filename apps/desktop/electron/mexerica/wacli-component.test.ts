// The wacli tool's install and update, against fictitious releases in temporary folders.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { ComponentError } from './plugin-component-release.ts'
import { WACLI_BUILDS, wacliBuild, wacliRoot, wacliStore } from './wacli-component.ts'

import type { Fetch } from './plugin-component-release.ts'
import type { WacliBuild, WacliDeps } from './wacli-component.ts'

const posix = process.platform !== 'win32'
const temps: string[] = []
const temp = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wacli-test-'))

  temps.push(dir)

  return dir
}

after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true })
})

const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

/** A release like the project's: an archive with the program and its license. */
function release(version: string, script = `#!/bin/sh\necho "wacli ${version}"\n`) {
  const dir = temp()

  writeFileSync(path.join(dir, 'wacli'), script, { mode: 0o755 })
  writeFileSync(path.join(dir, 'LICENSE'), 'MIT License')
  const archive = path.join(temp(), 'release.tar.gz')

  execFileSync('/usr/bin/tar', ['-czf', archive, '-C', dir, './wacli', './LICENSE'])
  const bytes = readFileSync(archive)
  const build: WacliBuild = {
    archive: `wacli_${version}_test.tar.gz`,
    archiveSha256: sha(bytes),
    programSha256: sha(script),
  }

  return { version, script, bytes, build }
}

const serves =
  (bytes: Buffer, asked: string[] = [], status = 200): Fetch =>
  (url) => {
    asked.push(url)

    return Promise.resolve({
      ok: status === 200,
      status,
      arrayBuffer: () => Promise.resolve(new Uint8Array(bytes).buffer),
    })
  }

const storeFor = (
  root: string,
  made: ReturnType<typeof release>,
  deps: WacliDeps = {},
  asked: string[] = [],
) =>
  wacliStore(root, {
    version: made.version,
    build: made.build,
    fetch: serves(made.bytes, asked),
    ...deps,
  })

const failsWith = (code: ComponentError['code']) => (error: unknown) =>
  error instanceof ComponentError && error.code === code

test('every published target is pinned by its archive and program checksums', () => {
  assert.deepEqual(Object.keys(WACLI_BUILDS).sort(), [
    'darwin-arm64',
    'darwin-x64',
    'linux-arm64',
    'linux-x64',
    'win32-x64',
  ])
  for (const build of Object.values(WACLI_BUILDS)) {
    assert.match(build.archive, /^wacli_0\.30\.2_[a-z0-9_]+\.(tar\.gz|zip)$/u)
    assert.match(build.archiveSha256, /^[a-f0-9]{64}$/u)
    assert.match(build.programSha256, /^[a-f0-9]{64}$/u)
  }
  assert.equal(wacliBuild('linux', 'ia32'), undefined)
  assert.equal(wacliRoot('/home/x'), path.join('/home/x', '.mexerica', 'wacli'))
})

test('`mexerica wacli` pins the same release as the app', () => {
  const cli = readFileSync(new URL('../../../cli/src/mexerica/wacli.rs', import.meta.url), 'utf8')

  for (const [target, build] of Object.entries(WACLI_BUILDS)) {
    if (target === 'win32-x64') continue
    assert.ok(cli.includes(build.archive), `${target} name`)
    assert.ok(cli.includes(build.archiveSha256), `${target} archive`)
    assert.ok(cli.includes(build.programSha256), `${target} program`)
  }
})

test(
  'installs the program from the official release and runs it first',
  { skip: !posix },
  async () => {
    const root = temp()
    const made = release('0.30.2')
    const asked: string[] = []
    const store = storeFor(root, made, {}, asked)

    assert.deepEqual(store.state(), {})
    assert.deepEqual(await store.install(), { installed: { version: '0.30.2' } })
    assert.deepEqual(asked, [
      'https://github.com/openclaw/wacli/releases/download/v0.30.2/wacli_0.30.2_test.tar.gz',
    ])
    assert.deepEqual(store.state(), { installed: { version: '0.30.2' } })
    assert.equal(execFileSync(store.program, ['--version']).toString(), 'wacli 0.30.2\n')
    assert.equal(statSync(store.program).mode & 0o777, 0o700)
    assert.deepEqual(readdirSync(root).sort(), ['LICENSE', 'bin', 'state.json'])

    await store.install()
    assert.equal(asked.length, 1, 'installed already: nothing is downloaded again')
  },
)

test('updates an older version installed before', { skip: !posix }, async () => {
  const root = temp()

  await storeFor(root, release('0.30.1')).install()
  const next = storeFor(root, release('0.30.2'))

  assert.deepEqual(next.state(), { installed: { version: '0.30.1' } })
  await next.install()
  assert.deepEqual(next.state(), { installed: { version: '0.30.2' } })
  assert.equal(execFileSync(next.program, ['--version']).toString(), 'wacli 0.30.2\n')
})

test('a failed download or check keeps the working version', { skip: !posix }, async () => {
  const root = temp()
  const old = release('0.30.1')

  await storeFor(root, old).install()
  const state = readFileSync(path.join(root, 'state.json'), 'utf8')
  const made = release('0.30.2')
  const broken = release('0.30.2', '#!/bin/sh\nexit 1\n')
  const cases: [string, ReturnType<typeof release>, WacliDeps, ComponentError['code']][] = [
    ['server error', made, { fetch: serves(made.bytes, [], 500) }, 'download'],
    ['no network', made, { fetch: () => Promise.reject(new Error('offline')) }, 'download'],
    ['missing file', made, { fetch: serves(made.bytes, [], 404) }, 'download'],
    ['changed archive', made, { fetch: serves(Buffer.from('other')) }, 'checksum'],
    ['changed program', made, { build: { ...made.build, programSha256: sha('x') } }, 'checksum'],
    ['does not run', broken, {}, 'unsupported'],
  ]

  for (const [name, next, deps, code] of cases) {
    await assert.rejects(storeFor(root, next, deps).install(), failsWith(code), name)
    assert.equal(readFileSync(path.join(root, 'bin', 'wacli'), 'utf8'), old.script, name)
    assert.equal(readFileSync(path.join(root, 'state.json'), 'utf8'), state, name)
    assert.deepEqual(readdirSync(root).sort(), ['LICENSE', 'bin', 'state.json'], name)
  }
})

test(
  'a file the app did not put there is never replaced or removed',
  { skip: !posix },
  async () => {
    const root = temp()
    const made = release('0.30.2')
    const store = storeFor(root, made)

    mkdirSync(path.join(root, 'bin'), { recursive: true })
    writeFileSync(store.program, 'the person’s own build')
    assert.deepEqual(store.state(), {})
    await assert.rejects(store.install(), failsWith('foreign'))
    store.uninstall()
    assert.equal(readFileSync(store.program, 'utf8'), 'the person’s own build')
  },
)

test('a newer version installed is not replaced by an older one', { skip: !posix }, async () => {
  const root = temp()

  await storeFor(root, release('0.31.0')).install()
  await assert.rejects(storeFor(root, release('0.30.2')).install(), failsWith('older'))
})

test(
  'removing takes the program only: wacli’s session and messages stay',
  { skip: !posix },
  async () => {
    const home = temp()
    const session = path.join(home, '.local', 'state', 'wacli', 'session.db')

    mkdirSync(path.dirname(session), { recursive: true })
    writeFileSync(session, 'fictitious session')
    const store = storeFor(wacliRoot(home), release('0.30.2'))

    await store.install()
    store.uninstall()
    assert.equal(existsSync(store.program), false)
    assert.deepEqual(store.state(), {})
    assert.equal(readFileSync(session, 'utf8'), 'fictitious session')
  },
)

/** A release as Windows gets it, made where the path is plain so that any tar can write it. */
function windowsRelease(tar: string, version: string) {
  const dir = temp()
  const program = `fictitious wacli ${version}`

  writeFileSync(path.join(dir, 'wacli.exe'), program)
  writeFileSync(path.join(dir, 'LICENSE'), 'MIT License')
  execFileSync(tar, ['-czf', 'release.tar.gz', 'wacli.exe', 'LICENSE'], { cwd: dir })
  const bytes = readFileSync(path.join(dir, 'release.tar.gz'))
  const build: WacliBuild = {
    archive: `wacli_${version}_test.tar.gz`,
    archiveSha256: sha(bytes),
    programSha256: sha(program),
  }

  return { version, script: program, bytes, build }
}

/** Off Windows, a stand-in for its tar: it opens no path with letters outside a code page. */
function codePageTar() {
  const systemRoot = temp()

  mkdirSync(path.join(systemRoot, 'System32'))
  writeFileSync(
    path.join(systemRoot, 'System32', 'tar.exe'),
    `#!/bin/sh
export LC_ALL=C
for arg in "$@"; do
  case "$arg" in *[!\\ -~]*) echo "Error opening archive" >&2; exit 1 ;; esac
done
exec /usr/bin/tar "$@"
`,
    { mode: 0o755 },
  )

  return systemRoot
}

// The fictitious profile is named in an alphabet no Western code page has. On Windows this
// runs the system's own tar.
test('on Windows, a profile named in another alphabet installs, updates and keeps', async () => {
  const before = process.env.SystemRoot

  if (posix) process.env.SystemRoot = codePageTar()
  try {
    const tar = posix ? '/usr/bin/tar' : path.join(before ?? '', 'System32', 'tar.exe')
    const root = wacliRoot(path.join(temp(), '利用者 Ω'))
    const windows: WacliDeps = { platform: 'win32', tryOut: () => Promise.resolve(true) }
    const old = windowsRelease(tar, '0.30.1')
    const made = windowsRelease(tar, '0.30.2')

    await storeFor(root, old, windows).install()
    const store = storeFor(root, made, windows)

    await assert.rejects(
      storeFor(root, made, { ...windows, fetch: serves(made.bytes, [], 500) }).install(),
      failsWith('download'),
    )
    assert.equal(readFileSync(store.program, 'utf8'), old.script)
    await store.install()
    assert.equal(readFileSync(store.program, 'utf8'), made.script)
    assert.deepEqual(store.state(), { installed: { version: '0.30.2' } })
    assert.deepEqual(readdirSync(root).sort(), ['LICENSE', 'bin', 'state.json'])
    store.uninstall()
    assert.deepEqual(store.state(), {})
  } finally {
    if (before === undefined) delete process.env.SystemRoot
    else process.env.SystemRoot = before
  }
})

test('a computer with no published program installs nothing', async () => {
  const store = wacliStore(temp(), { platform: 'linux', arch: 'ia32' })

  await assert.rejects(store.install(), failsWith('unsupported'))
  assert.deepEqual(store.state(), {})
})
