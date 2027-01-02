// Mexerica: prepares a disposable Mac or Windows CI machine and runs pi-installed.ts (or -move) on it:
// the two stores, the dependencies, the installer (built here with --build) installed as a person
// installs it. From the repository root: node scripts/e2e/pi-installed-ci.mjs --out <folder> [--build] [--move] [--cost] [--finish] [--switch] [--opencode [--rounds 1-5]] [--update]
// [--own [--installer <package signed as the published one>]]
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    build: { type: 'boolean' },
    move: { type: 'boolean' },
    cost: { type: 'boolean' },
    finish: { type: 'boolean' },
    switch: { type: 'boolean' },
    opencode: { type: 'boolean' },
    rounds: { type: 'string', default: '1-10' },
    update: { type: 'boolean' },
    own: { type: 'boolean' },
    installer: { type: 'string' },
  },
})
/** The proofs asked for by name, each its own script; none named is the installed app with Pi. */
const named = ['move', 'cost', 'finish', 'switch', 'opencode'].filter((name) => values[name])
const out = resolve(values.out)
const windows = process.platform === 'win32'
const desktop = resolve('apps/desktop')
const work = join(tmpdir(), 'pi-installed-ci')

mkdirSync(out, { recursive: true })
mkdirSync(work, { recursive: true })

/** npm, pnpm and the like are .cmd files on Windows, which only a shell starts. */
function run(command, cwd = process.cwd(), env = process.env) {
  console.log(`$ ${command}`)
  execFileSync(command, { cwd, env, shell: true, stdio: 'inherit' })
}

const STORES = {
  darwin: {
    mongod: [
      'https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz',
      'f81cb258434d548dca7244d599c82eb339043d8dedd0b1b807870c9d263117f2',
    ],
    rustfs: [
      'https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip',
      '06e32a681c16930fb5414df64c96151fe3370321fab0403a83a83a015874c39a',
    ],
  },
  win32: {
    mongod: [
      'https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-8.0.32.zip',
      '5a0675fdec49b544cd5d374ad50a9a594cf5b3278b5ace658aa51cbb4df17177',
    ],
    rustfs: [
      'https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-windows-x86_64-v1.0.0.zip',
      '4ccf5858ce8e6f70f01af2394c8cc0e0878ee77faa6c20d3179153476554b7d8',
    ],
  },
}

const find = (folder, name) =>
  readdirSync(folder, { recursive: true })
    .map((file) => join(folder, file))
    .find((file) => file.endsWith(name))

async function store(program) {
  const [url, sha256] = STORES[process.platform][program]
  const folder = join(work, program)
  const archive = join(work, url.split('/').at(-1))
  const response = await fetch(url)

  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())

  if (createHash('sha256').update(bytes).digest('hex') !== sha256)
    throw new Error(`${program}: wrong digest`)
  writeFileSync(archive, bytes)
  mkdirSync(folder, { recursive: true })
  // Windows' own tar opens a zip; Git's, first on PATH in its shell, does not.
  const tar = windows ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'

  execFileSync(tar, ['-xf', archive, '-C', folder], { stdio: 'inherit' })
  const file = find(folder, windows ? `${program}.exe` : program)

  if (!windows) execFileSync('chmod', ['+x', file])

  return file
}

/** The installer to prove: the one given, or the one this checkout built. */
function built() {
  if (values.installer) return resolve(values.installer)
  const release = join(desktop, 'release')
  const name = readdirSync(release).find(
    (file) => file.endsWith(windows ? '.exe' : '.dmg') && file.startsWith('Mexerica'),
  )

  return join(release, name)
}

/** The commands that put a Mac's disk image in Applications, over what is there. */
function fromImage(installer) {
  const volume = join(work, 'volume')

  return [
    `hdiutil attach -readonly -nobrowse -mountpoint "${volume}" "${installer}"`,
    'rm -rf /Applications/Mexerica.app',
    `ditto "${volume}/Mexerica.app" /Applications/Mexerica.app`,
    `hdiutil detach "${volume}"`,
  ].join(' && ')
}

/** A published installer, checked against the digests of its release. */
function published(version) {
  const base = `https://github.com/guilherme-vasques-ltda/mexerica-power/releases/download/desktop-v${version}`
  const suffix = windows ? 'x64.exe' : `${process.arch}.dmg`
  const name = `Mexerica-${version}-${suffix}`
  // curl, not fetch: a connection fetch kept from before the long build is dead by now.
  const get = (file) => {
    const to = join(work, file)

    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', to, `${base}/${file}`], {
      stdio: 'inherit',
    })

    return readFileSync(to)
  }
  const digest = createHash('sha256').update(get(name)).digest('hex')

  if (!String(get('SHA256SUMS.txt')).includes(`${digest}  ${name}`))
    throw new Error(`${name}: wrong digest`)

  return join(work, name)
}

function install(installer) {
  console.log(`Installing ${installer}`)
  if (windows) {
    execFileSync(installer, ['/S'], { stdio: 'inherit' })

    return join(process.env.LOCALAPPDATA, 'Programs', 'Mexerica', 'Mexerica.exe')
  }
  run(fromImage(installer))

  return '/Applications/Mexerica.app/Contents/MacOS/Mexerica'
}

/** The environment of a computer where Git was never installed, as the app would read it. */
function withoutGit() {
  const empty = join(work, 'no-program-files')

  mkdirSync(empty, { recursive: true })
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) =>
        !['path', 'programfiles', 'programfiles(x86)', 'programw6432'].includes(name.toLowerCase()),
    ),
  )
  const path = (process.env.PATH ?? process.env.Path ?? '')
    .split(delimiter)
    .filter((dir) => dir && !/git|msys|mingw|cygwin/iu.test(dir))
    .filter((dir) => /system32/iu.test(dir) || !existsSync(join(dir, 'bash.exe')))
    .join(delimiter)

  return {
    ...env,
    PATH: path,
    ProgramFiles: empty,
    'ProgramFiles(x86)': empty,
    ProgramW6432: empty,
  }
}

run('npm install --global bun@1.4.5 pnpm@10')
// npm leaves only a .cmd shim on Windows, which a program started without a shell does not find.
if (windows) {
  const modules = execFileSync('npm root --global', { shell: true, encoding: 'utf8' }).trim()

  process.env.PATH = `${join(modules, 'bun', 'bin')}${delimiter}${process.env.PATH}`
}
run('bun install --frozen-lockfile')
run('bun install --frozen-lockfile', resolve('apps/backend'))
const env = { ...process.env, MONGOD: await store('mongod'), RUSTFS: await store('rustfs') }

if (values.build) {
  const target = `${process.platform}-${process.arch}`
  const installer = windows ? '--win nsis:x64' : `--mac dmg --${process.arch}`
  const build = {
    ...process.env,
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    ELECTRON_BUILDER_COMPRESSION_LEVEL: '1',
    // openab without the release's whole-program optimisation, which alone takes 20 minutes here.
    CARGO_PROFILE_RELEASE_LTO: 'false',
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '16',
  }

  // The Mac's screen helper is written in Go, which the runner does not put on PATH by itself.
  if (!windows && spawnSync('go', ['version']).status !== 0) run('brew install go')
  run('pnpm install --frozen-lockfile', desktop)
  run(`node local-runtime/prepare.mjs --targets ${target} --require`, desktop, build)
  run('pnpm exec vite build', desktop, build)
  run(`pnpm exec electron-builder ${installer} --publish never`, desktop, build)
}
/** The server from before the switch for Pi. */
function olderServer() {
  const commit = '5ca6ca51623015dbbde0e2fd0244327200ea954e'
  const folder = join(work, 'older')

  run(`git fetch --depth 1 origin ${commit}`)
  run(`git worktree add --force --detach "${folder}" ${commit}`)
  run('bun install --frozen-lockfile', folder)
  run('bun install --frozen-lockfile', join(folder, 'apps/backend'))

  return join(folder, 'apps/backend')
}
const oldBackend = (values.switch || values.own) && olderServer()
// A Mac asks for the keychain's password when another signature opens what the published app kept,
// so only a package signed like it goes over it there.
const overPublished = values.own && (windows || values.installer)
// For the update, the published app goes in first and the script installs this one over it.
const executable = install(
  values.update || overPublished ? published(values.own ? '0.187.2' : '0.186.1') : built(),
)
const prove = (name, more, extra, script = 'pi-installed.ts') => {
  const artifacts = join(out, name)

  mkdirSync(artifacts, { recursive: true })
  console.log(`== ${name}`)
  console.log(
    `app processes before: ${windows ? spawnSync('tasklist', ['/FI', 'IMAGENAME eq Mexerica.exe'], { encoding: 'utf8' }).stdout : ''}`,
  )
  const ended = spawnSync(
    process.execPath,
    ['--experimental-strip-types', `scripts/e2e/${script}`, '--app', executable, ...extra],
    {
      env: {
        ...more,
        ELECTRON_ENABLE_LOGGING: '1',
        MONGOD: env.MONGOD,
        RUSTFS: env.RUSTFS,
        E2E_ARTIFACTS: artifacts,
      },
      stdio: 'inherit',
      timeout: 30 * 60_000,
    },
  )

  console.log(`== ${name}: exit ${ended.status}`)
  // A script that broke leaves its stores running, and they hold their files.
  if (windows)
    for (const program of ['mongod.exe', 'rustfs.exe', 'bun.exe'])
      spawnSync('taskkill', ['/F', '/T', '/IM', program], { stdio: 'ignore' })
  // The stores' data is large and says nothing the logs do not.
  for (const folder of ['mongo', 'storage'])
    rmSync(join(artifacts, folder), { recursive: true, force: true, maxRetries: 5 })
  console.log(readFileSync(join(artifacts, 'passos.log'), 'utf8'))

  return ended.status === 0
}
const scripts = {
  move: 'pi-installed-move.ts',
  cost: 'pi-installed-cost.ts',
  finish: 'pi-installed-finish.ts',
  switch: 'pi-installed-switch.ts',
  opencode: 'opencode-move-installed.ts',
}
const over = () => (windows ? `"${built()}" /S` : fromImage(built()))

function proofs() {
  if (values.own) {
    const own = (name, more, extra) =>
      prove(name, { ...env, ...more }, ['--old', oldBackend, ...extra], 'pi-installed-own.ts')

    if (!windows) return [own('own', {}, overPublished ? ['--upgrade', over()] : [])]
    // Windows gives a program no home of 260 characters or more. In this folder the app's own are as
    // long as in the profile of a person with a name of ten letters; in the computer's, longer.
    const usual = 'C:\\t'

    mkdirSync(usual, { recursive: true })
    const first = prove(
      'enter',
      { ...env, TEMP: usual, TMP: usual },
      ['--times', '12', '--upgrade', over()],
      'pi-installed-enter.ts',
    )

    return [first]
  }
  if (values.update) return [prove('update', env, ['--upgrade', over()], 'pi-installed-update.ts')]
  if (named.length)
    return named.map((name) => {
      const extra = { opencode: ['--rounds', values.rounds], switch: ['--old', oldBackend] }

      return prove(name, env, extra[name] ?? [], scripts[name])
    })

  return [prove('complete', env, [])]
}
const ok = proofs()

// After the first: a downloaded Bash would stay and hide that the computer's own was used.
if (windows && !named.length && !values.update && !values.own)
  ok.push(prove('without-git', withoutGit(), ['--only', 'bash']))
process.exit(ok.every(Boolean) ? 0 : 1)
