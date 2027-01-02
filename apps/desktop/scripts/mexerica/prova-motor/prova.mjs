import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { saida: { type: 'string' }, rodadas: { type: 'string' } },
})
const head = '55f06fd1da944a978a2fd6ae00b4025efd0699f4'
if (process.platform !== 'win32' || values.rodadas !== '1') throw new Error('Use one Windows build')
const published = path.resolve(values.saida)
const raw = fs.mkdtempSync(path.join(path.dirname(published), 'choice-build-private-'))
const source = path.join(raw, 'src')
const desktop = path.join(source, 'apps', 'desktop')
const cmd = process.env.ComSpec ?? 'cmd.exe'
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    /^(PATH|COMSPEC|PATHEXT|SYSTEMROOT|WINDIR|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|PROGRAMFILES(\(X86\))?|PROGRAMDATA|HOMEDRIVE|HOMEPATH|USERPROFILE|LOCALAPPDATA|APPDATA|TEMP|TMP|CARGO_HOME|RUSTUP_HOME|PROCESSOR_IDENTIFIER)$/i.test(
      name,
    ),
  ),
)
Object.assign(env, {
  CI: 'true',
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  ELECTRON_BUILDER_COMPRESSION_LEVEL: '1',
})
const deadline = Date.now() + 32 * 60_000
const log = fs.openSync(path.join(raw, 'build.log'), 'w')

function run(stage, command, args, cwd = source, capture = false) {
  console.log(stage)
  const timeout = deadline - Date.now()
  if (timeout <= 0) throw new Error('Build time expired')
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: ['ignore', capture ? 'pipe' : log, log],
    encoding: 'utf8',
    timeout,
    windowsHide: true,
  })
  if (result.status !== 0) throw new Error(`${stage}: ${result.error?.code ?? result.status}`)
  return result.stdout?.trim()
}

const pnpm = (stage, args) =>
  run(
    stage,
    cmd,
    ['/d', '/c', 'npm.cmd', 'exec', '--yes', '--package', 'pnpm@10.34.9', '--', 'pnpm', ...args],
    desktop,
  )

try {
  fs.mkdirSync(source)
  run('source-init', 'git', ['init', '--quiet'])
  run('source-fetch', 'git', [
    'fetch',
    '--depth=1',
    'https://github.com/guilherme-vasques-ltda/mexerica-power.git',
    head,
  ])
  run('source-checkout', 'git', ['checkout', '--detach', 'FETCH_HEAD'])
  if (run('source-verify', 'git', ['rev-parse', 'HEAD'], source, true) !== head)
    throw new Error('Incorrect candidate revision')
  pnpm('dependencies', ['install', '--frozen-lockfile'])
  run(
    'native',
    process.execPath,
    ['local-runtime/prepare.mjs', '--targets', 'win32-x64', '--require'],
    desktop,
  )
  pnpm('app', ['exec', 'vite', 'build'])
  pnpm('installer', ['exec', 'electron-builder', '--win', 'nsis:x64', '--publish', 'never'])

  const release = path.join(desktop, 'release')
  const name = fs.readdirSync(release).filter((file) => /^Mexerica-[\d.]+-x64\.exe$/u.test(file))
  if (name.length !== 1) throw new Error('Expected one Windows installer')
  const installer = path.join(release, name[0])
  const stat = fs.lstatSync(installer)
  if (!stat.isFile() || stat.size < 1_000_000) throw new Error('Incomplete Windows installer')
  const hash = createHash('sha256')
  for await (const bytes of fs.createReadStream(installer)) hash.update(bytes)
  fs.mkdirSync(published)
  fs.renameSync(installer, path.join(published, 'Mexerica-Windows-x64.exe'))
  console.log(`installer ${head} sha256 ${hash.digest('hex')}`)
} finally {
  fs.closeSync(log)
}
