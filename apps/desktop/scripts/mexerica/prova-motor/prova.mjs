// Proof branch only, never merged. Installs the public Desktop release on the hosted machine and
// checks four features in it against a local stack with invented data and scripted agents.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const VERSION = '0.187.2'
// The branch of the fix; the public installer only lends its prebuilt local runtime.
const COMMIT = 'f0a3f52f97942a2eba30cb540dee7da29f300c66'
const REPO = 'https://github.com/guilherme-vasques-ltda/mexerica-power'
const win = process.platform === 'win32'
const out = resolve(process.argv[process.argv.indexOf('--saida') + 1])
const work = join(process.env.RUNNER_TEMP ?? tmpdir(), 'entregas')
const src = join(work, 'src')
const tools = join(work, 'tools')

for (const dir of [out, work, tools]) mkdirSync(dir, { recursive: true })
const run = (command, args, options = {}) => {
  console.log('$', command, args.join(' '))
  execFileSync(command, args, { stdio: 'inherit', shell: win && (command === 'npm' || command === 'pnpm'), ...options })
}
const download = (url, name) => {
  const file = join(work, name)

  run('curl', ['-fsSL', '--retry', '3', '-o', file, url])

  return file
}
const sha256 = async (file) => {
  const hash = createHash('sha256')

  for await (const chunk of createReadStream(file)) hash.update(chunk)

  return hash.digest('hex')
}
const find = (dir, name) => {
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true }))
    if (entry.isFile() && entry.name === name) return join(entry.parentPath, entry.name)
  throw new Error(`${name} not found under ${dir}`)
}
const edit = (file, from, to) => {
  const path = join(src, file)
  const text = readFileSync(path, 'utf8').replaceAll('\r\n', '\n')

  if (!text.includes(from)) throw new Error(`${file}: expected text not found: ${from}`)
  writeFileSync(path, text.replace(from, to))
}

// The published installer, checked against the release's own list.
const installer = win ? `Mexerica-${VERSION}-x64.exe` : `Mexerica-${VERSION}-arm64.dmg`
const release = `${REPO}/releases/download/desktop-v${VERSION}`
const file = download(`${release}/${installer}`, installer)
const sums = readFileSync(download(`${release}/SHA256SUMS.txt`, 'SHA256SUMS.txt'), 'utf8')
const digest = await sha256(file)

if (!sums.includes(`${digest}  ${installer}`) && !sums.includes(`${digest} *${installer}`))
  throw new Error('The installer does not match the release checksums')
writeFileSync(join(out, 'installer.txt'), `${installer}\n${digest}\n`)
let binary
let resources

if (win) {
  run(file, ['/S'])
  const root = join(process.env.LOCALAPPDATA, 'Programs', 'Mexerica')

  binary = join(root, 'Mexerica.exe')
  resources = join(root, 'resources')
} else {
  const volume = join(work, 'volume')
  const app = join(work, 'Mexerica.app')

  run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', volume, file])
  run('ditto', [join(volume, 'Mexerica.app'), app])
  run('hdiutil', ['detach', volume])
  binary = join(app, 'Contents/MacOS/Mexerica')
  resources = join(app, 'Contents/Resources')
}
if (!existsSync(binary)) throw new Error('The installed app is missing')

// The source of that release, for the local stack.
run('git', ['init', '-q', src])
run('git', ['-C', src, 'config', 'core.autocrlf', 'false'])
run('git', ['-C', src, 'fetch', '-q', '--depth', '1', REPO, COMMIT])
run('git', ['-C', src, 'checkout', '-q', 'FETCH_HEAD'])
mkdirSync(join(src, 'scripts/e2e/mepo'), { recursive: true })
cpSync(join(import.meta.dirname, 'entregas'), join(src, 'scripts/e2e/mepo'), { recursive: true })
const target = win ? 'win32-x64' : 'darwin-arm64'

cpSync(join(resources, 'local-runtime'), join(src, 'apps/desktop/build/local-runtime', target), {
  recursive: true,
  verbatimSymlinks: true,
})

// The end-to-end harness expects Linux or macOS.
if (win) {
  const processes = 'scripts/e2e/processes.ts'

  edit(processes, "['PATH', 'HOME', 'LD_LIBRARY_PATH', 'DISPLAY', 'XAUTHORITY', 'DOCKER_HOST']",
    "['PATH', 'HOME', 'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'NUMBER_OF_PROCESSORS']")
  edit(processes, 'detached: true,', 'detached: false,')
  edit(processes, '    return process.kill(-child.pid!, signal)', "    if (signal === 0) return process.kill(child.pid!, 0)\n    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])\n\n    return true")
  edit(processes, 'export function withoutAgentClis(path: string): string {\n  return path', 'export function withoutAgentClis(path: string): string {\n  if (path) return path\n\n  return path')
  const computer = 'scripts/e2e/second-computer.ts'

  edit(computer, "process.platform === 'darwin' ? `darwin-${process.arch}` : 'linux-x64'", "'win32-x64'")
  edit(computer, "PATH: `${join(home, '.local', 'bin')}:${withoutAgentClis(process.env.PATH ?? '')}`,",
    "PATH: `${join(home, '.local', 'bin')};${withoutAgentClis(process.env.PATH ?? '')}`,\n    USERPROFILE: home,\n    APPDATA: join(home, 'AppData', 'Roaming'),\n    LOCALAPPDATA: join(home, 'AppData', 'Local'),")
  edit(computer, "      copyFileSync(join(import.meta.dirname, 'fixture-claude.mjs'), join(bin, 'claude'))\n      chmodSync(join(bin, 'claude'), 0o755)",
    "      execFileSync('bun', ['build', '--compile', join(import.meta.dirname, 'fixture-claude.mjs'), `--outfile=${join(bin, 'claude.exe')}`], { stdio: 'ignore' })")
  // No scripted Codex on Windows; none of these checks uses one.
  edit('scripts/e2e/stack.ts', "    ['E2E Codex agent', 'codex', 'codex'],\n", '')
  edit('scripts/e2e/storage.ts', "      '/dev/null',", "      'NUL',")
}

// A screen wide enough for real windows of the widths to check.
if (win) run('powershell', ['-NoProfile', '-Command', 'Set-DisplayResolution -Width 1920 -Height 1080 -Force; Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::VirtualScreen'])
run('npm', ['install', '-g', 'bun@1.4.5', 'pnpm@10'])
const bun = win ? join(execFileSync('npm', ['root', '-g'], { shell: true }).toString().trim(), 'bun', 'bin') : ''

if (bun) process.env.PATH = `${bun};${process.env.PATH}`
run('bun', ['--version'])
run('bun', ['install', '--frozen-lockfile'], { cwd: join(src, 'apps/backend') })
run('bun', ['install', '--frozen-lockfile', '--ignore-scripts'], { cwd: src })
const desktop = join(src, 'apps/desktop')
const building = { cwd: desktop, env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=6000', CSC_IDENTITY_AUTO_DISCOVERY: 'false' } }

run('pnpm', ['install', '--frozen-lockfile'], building)
run('pnpm', ['exec', 'vite', 'build'], building)
run('pnpm', ['exec', 'electron-builder', '--dir', '--publish', 'never', ...(win ? [] : ['--arm64', '-c.mac.identity=-', '-c.mac.hardenedRuntime=false', '-c.mac.notarize=false'])], building)
binary = join(desktop, 'release', win ? 'win-unpacked/Mexerica.exe' : 'mac-arm64/Mexerica.app/Contents/MacOS/Mexerica')
if (!existsSync(binary)) throw new Error('The built app is missing')

// The same database and file store versions the end-to-end run uses, as native programs.
const mongo = download(
  win
    ? 'https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-8.0.32.zip'
    : 'https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz',
  win ? 'mongo.zip' : 'mongo.tgz',
)
const rustfs = download(
  `https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-${win ? 'windows-x86_64' : 'macos-aarch64'}-v1.0.0.zip`,
  'rustfs.zip',
)

for (const archive of [mongo, rustfs]) {
  if (win) run(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', tools])
  else if (archive.endsWith('.zip')) run('unzip', ['-qo', archive, '-d', tools])
  else run('tar', ['-xzf', archive, '-C', tools])
}
const mongod = find(tools, win ? 'mongod.exe' : 'mongod')
const store = find(tools, win ? 'rustfs.exe' : 'rustfs')

if (!win) run('chmod', ['+x', store])
const data = join(work, 'db')

mkdirSync(data, { recursive: true })
const database = spawn(mongod, ['--bind_ip', '127.0.0.1', '--port', '27999', '--dbpath', data, '--replSet', 'rs0'], {
  stdio: 'ignore',
})
const artifacts = join(work, 'artifacts')

mkdirSync(artifacts, { recursive: true })
const proof = spawnSync('node', ['--experimental-strip-types', 'scripts/e2e/mepo/composer.ts'], {
  cwd: src,
  stdio: 'inherit',
  timeout: 15 * 60_000,
  env: {
    ...process.env,
    APP_BIN: binary,
    SAIDA: out,
    RUSTFS: store,
    E2E_ARTIFACTS: artifacts,
    E2E_MONGODB_URI: 'mongodb://127.0.0.1:27999/?directConnection=true',
  },
})

database.kill()
// Logs of the local stack only: invented data, and no sign-in file.
for (const name of readdirSync(artifacts))
  if (name.endsWith('.log') || name.endsWith('.jsonl')) cpSync(join(artifacts, name), join(out, name))
process.exit(proof.status ?? 1)
