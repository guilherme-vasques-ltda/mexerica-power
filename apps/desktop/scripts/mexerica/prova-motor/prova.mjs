// Test packages of the "Mexerica Teste" build for one system, made and tried on this disposable
// machine beside the published version. Nothing is signed with a certificate or published.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const PUBLISHED = '0.179.0'
const windows = process.platform === 'win32'
const arch = process.env.GITHUB_REF_NAME?.endsWith('x64') || windows ? 'x64' : 'arm64'
const target = `${process.platform}-${arch}`
const root = process.cwd()
const desktop = path.join(root, 'apps/desktop')
const out = path.resolve(process.argv[process.argv.indexOf('--saida') + 1])
const release = path.join(desktop, 'release')
const lines = []
const began = Date.now()

mkdirSync(out, { recursive: true })
const say = (line) => {
  const text = `[${Math.round((Date.now() - began) / 1000)}s] ${line}`

  console.log(text)
  lines.push(text)
  writeFileSync(path.join(out, 'resumo.txt'), `${lines.join('\n')}\n`)
}
const run = (command, args, cwd = root, env = process.env) =>
  execFileSync(command, args, { cwd, env, stdio: 'inherit', shell: windows && /^(npm|pnpm)$/.test(command) })
const read = (command, args, cwd = root) => execFileSync(command, args, { cwd, encoding: 'utf8' }).trim()
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000))
let failed = false
const check = (name, ok, detail = '') => {
  if (!ok) failed = true
  say(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
}
/** Every file under `folder` with its hash, to show that nothing in it changed. */
const fingerprint = (folder) => {
  const hash = createHash('sha256')

  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true }).sort((a, b) =>
    path.join(a.parentPath, a.name) < path.join(b.parentPath, b.name) ? -1 : 1,
  )) {
    if (!entry.isFile()) continue
    const file = path.join(entry.parentPath, entry.name)

    hash.update(path.relative(folder, file)).update(readFileSync(file))
  }

  return hash.digest('hex').slice(0, 16)
}

say(`source ${read('git', ['rev-parse', 'HEAD'])}, target ${target}`)
run('git', ['sparse-checkout', 'disable'])
run('npm', ['install', '--global', 'pnpm@10.34.9'])
if (!windows) run('brew', ['install', '--quiet', 'go'])
run('pnpm', ['install', '--frozen-lockfile'], desktop)
run(process.execPath, ['local-runtime/prepare.mjs', '--targets', target, '--require'], desktop)
say('local runtime ready')
run('pnpm', ['exec', 'vite', 'build'], desktop)
say('app built')
const noIdentity = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }

if (windows) run('pnpm', ['exec', 'electron-builder', '--win', 'nsis:x64', '--publish', 'never'], desktop, noIdentity)
else
  run(
    'pnpm',
    ['exec', 'electron-builder', '--mac', 'dmg', 'zip', `--${arch}`, '--publish', 'never',
      '--config.mac.identity=-', '--config.mac.hardenedRuntime=false', '--config.mac.notarize=false'],
    desktop,
    noIdentity,
  )
const made = readdirSync(release).filter((name) => /^Mexerica-Teste-.*\.(dmg|zip|exe)$/.test(name))

for (const name of made) {
  cpSync(path.join(release, name), path.join(out, name))
  const sha = createHash('sha256').update(readFileSync(path.join(release, name))).digest('hex')

  say(`${sha}  ${name}`)
  writeFileSync(path.join(out, 'SHA256SUMS.txt'), `${sha}  ${name}\n`, { flag: 'a' })
}
check('packages made', made.length === (windows ? 1 : 2), made.join(', '))

const base = `https://github.com/guilherme-vasques-ltda/mexerica-power/releases/download/desktop-v${PUBLISHED}`
const download = (name) => {
  const file = path.join(process.env.RUNNER_TEMP, name)

  run('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '3', '--output', file, `${base}/${name}`])

  return file
}
const data = windows ? process.env.APPDATA : path.join(homedir(), 'Library/Application Support')
const started = []
const start = (file, log) => {
  const child = spawn(file, [], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' } })
  const app = { child, output: '', exit: undefined }

  started.push(app)
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => {
      app.output += chunk
      writeFileSync(path.join(out, log), app.output)
    })
  child.on('exit', (code, signal) => (app.exit = code ?? signal))
  child.on('error', (error) => (app.exit = String(error)))

  return app
}
const broken = (app) => /A JavaScript error occurred in the main process|App threw an error during load|\[bootstrap\].*/.exec(app.output)?.[0]
const alive = (app) => app.exit === undefined && !broken(app)
/** Windows of the app on the screen: a process alone is not an open app. */
const windowsOf = (app) => {
  if (windows)
    return Number(spawnSync('powershell', ['-NoProfile', '-Command',
      `@(Get-Process -Id ${app.child.pid} | Where-Object { $_.MainWindowHandle -ne 0 }).Count`], { encoding: 'utf8' }).stdout.trim())
  const file = path.join(process.env.RUNNER_TEMP, 'windows.swift')

  writeFileSync(file, `import CoreGraphics
let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
print(all.filter { w in
  (w["kCGWindowOwnerPID"] as? Int) == ${app.child.pid} && (w["kCGWindowLayer"] as? Int) == 0
    && (((w["kCGWindowBounds"] as? [String: Any])?["Height"] as? Double) ?? 0) > 300
}.count)
`)

  return Number(spawnSync('xcrun', ['swift', file], { encoding: 'utf8' }).stdout.trim())
}
const shot = (name) => {
  if (!windows) return void spawnSync('screencapture', ['-x', path.join(out, name)])
  spawnSync('powershell', ['-NoProfile', '-Command',
    `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${path.join(out, name)}')`])
}

let installedDir, testDir, installedExe, testExe

if (windows) {
  const programs = path.join(process.env.LOCALAPPDATA, 'Programs')
  const folders = () => (existsSync(programs) ? readdirSync(programs) : [])
  const before = folders()

  spawnSync(download(`Mexerica-${PUBLISHED}-x64.exe`), ['/S'])
  installedDir = path.join(programs, 'Mexerica')
  installedExe = path.join(installedDir, 'Mexerica.exe')
  check(`published ${PUBLISHED} installed`, existsSync(installedExe), folders().filter((name) => !before.includes(name)).join(', '))
} else {
  run('ditto', ['-x', '-k', download(`Mexerica-${PUBLISHED}-${arch}.zip`), '/Applications'])
  installedDir = '/Applications/Mexerica.app'
  installedExe = path.join(installedDir, 'Contents/MacOS/Mexerica')
  check(`published ${PUBLISHED} installed`, existsSync(installedExe))
}
const original = fingerprint(installedDir)

if (windows) {
  const programs = path.join(process.env.LOCALAPPDATA, 'Programs')
  const before = readdirSync(programs)
  const { status } = spawnSync(path.join(release, made[0]), ['/S'])
  const added = readdirSync(programs).filter((name) => !before.includes(name))

  testDir = path.join(programs, added[0] ?? 'missing')
  testExe = path.join(testDir, 'Mexerica Teste.exe')
  check('test app installed in a folder of its own', existsSync(testExe), `exit ${status}, new folder ${added.join(', ')}`)
} else {
  const dmg = path.join(release, made.find((name) => name.endsWith('.dmg')))
  const mount = path.join(process.env.RUNNER_TEMP, 'dmg')

  run('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mount])
  testDir = '/Applications/Mexerica Teste.app'
  run('ditto', [path.join(mount, 'Mexerica Teste.app'), testDir])
  run('hdiutil', ['detach', mount])
  testExe = path.join(testDir, 'Contents/MacOS/Mexerica Teste')
  const seal = spawnSync('codesign', ['--verify', '--deep', '--strict', '--verbose=1', testDir], { encoding: 'utf8' })

  check('the app is whole (ad-hoc seal, no certificate)', seal.status === 0, seal.stderr.trim().split('\n').slice(-2).join(' | '))
  say(`archs: ${read('lipo', ['-archs', testExe])}`)
  run('xattr', ['-w', 'com.apple.quarantine', '0083;00000000;Safari;', testDir])
  const gate = spawnSync('spctl', ['--assess', '--type', 'execute', '--verbose=2', testDir], { encoding: 'utf8' })

  say(`Gatekeeper on a downloaded copy: exit ${gate.status}, ${gate.stderr.trim().replaceAll('\n', ' | ')}`)
  run('xattr', ['-dr', 'com.apple.quarantine', testDir])
}

const oldData = path.join(data, 'Mexerica')
const newData = path.join(data, 'Mexerica Teste')

say(`profiles before: installed ${existsSync(oldData)}, test ${existsSync(newData)}`)
/** The first start of an Intel build is translated, which can take minutes on this machine. */
const settled = async (folder) => {
  const from = Date.now()

  while (!existsSync(path.join(folder, 'device-identity.json')) && Date.now() - from < 300_000) await wait(5)
  say(`${path.basename(folder)}: profile ready after ${Math.round((Date.now() - from) / 1000)} s`)
  await wait(35)
}
const test = start(testExe, 'app-teste.log')

await settled(newData)
shot('teste-sozinho.png')
check('the test app opens and stays open 35 s', alive(test), broken(test) ?? `exit ${test.exit}`)
check('its window is on the screen', windowsOf(test) > 0, `${windowsOf(test)} window`)
check('it made its own profile', existsSync(newData), newData)
check("it did not touch the installed app's profile", !existsSync(oldData))
const id = (folder) => {
  try {
    return JSON.parse(readFileSync(path.join(folder, 'device-identity.json'), 'utf8')).deviceId
  } catch {
    return null
  }
}
const installed = start(installedExe, 'app-instalado.log')

await settled(oldData)
shot('os-dois.png')
check('both apps stay open together', alive(test) && alive(installed), `test ${test.exit}, installed ${installed.exit}`)
check('the two windows are on the screen', windowsOf(test) > 0 && windowsOf(installed) > 0)
check('each has a profile', existsSync(oldData) && existsSync(newData))
say(`computer codes: test ${id(newData) ? 'set' : 'not yet'}, installed ${id(oldData) ? 'set' : 'not yet'}`)
if (id(newData) && id(oldData)) check('they are two computers to the server', id(newData) !== id(oldData))
check('the test app never looked for an update', !/latest(-mac)?\.yml|atualizacao-desligada|update feed/i.test(test.output))
for (const { child } of started) child.kill('SIGKILL')
if (windows) for (const name of ['Mexerica.exe', 'Mexerica Teste.exe']) spawnSync('taskkill', ['/F', '/T', '/IM', name])
await wait(5)
check('the installed app is byte for byte the same', fingerprint(installedDir) === original)

if (windows) {
  const marker = path.join(oldData, 'marcador.txt')

  writeFileSync(marker, 'fica')
  const uninstaller = readdirSync(testDir).find((name) => /^Uninstall.*\.exe$/i.test(name))

  spawnSync(path.join(testDir, uninstaller), ['/S'])
  await wait(20)
  check('uninstalling the test app removes only it', !existsSync(testExe) && existsSync(installedExe) && existsSync(marker))
}
say(failed ? 'DONE WITH FAILURES' : 'DONE')
process.exit(failed ? 1 : 0)
