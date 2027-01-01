import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const output = process.argv[process.argv.indexOf('--saida') + 1]
const summary = { packaged: false, launched: false, cookieProbe: false, fullRequests: null }

await mkdir(output, { recursive: true })
try {
  execFileSync('bash', [join(here, 'montar-corner.sh')], { stdio: 'inherit' })
  const install = join(process.env.RUNNER_TEMP, 'corner-install')
  const contents = join(install, 'Mexerica.app', 'Contents')

  await mkdir(install, { recursive: true })
  execFileSync('ditto', ['-x', '-k', '/tmp/main.zip', install])
  execFileSync('codesign', ['--verify', '--deep', join(install, 'Mexerica.app')])
  const paths = execFileSync('npx', ['--yes', '@electron/asar', 'list', join(contents, 'Resources/app.asar')], { encoding: 'utf8' })

  assert.match(paths, /skyberga-corner\.html/u)
  assert.match(paths, /skyberga-corner-preload\.cjs/u)
  summary.packaged = true
  const child = spawn(join(contents, 'MacOS', 'Mexerica'), [], { stdio: 'ignore' })

  try {
    await setTimeout(8000)
    assert.equal(child.exitCode, null)
    assert.ok(child.pid)
    process.kill(child.pid, 0)
    summary.launched = true
  } finally {
    child.kill()
  }
  const desktop = join(process.env.HOME, 'src', 'apps', 'desktop')

  execFileSync('node', [
    join(desktop, 'node_modules/electron/cli.js'),
    join(desktop, 'scripts/mexerica/prova-motor/corner-cookies.cjs'),
  ], { timeout: 45_000, stdio: 'inherit' })
  summary.cookieProbe = true
} finally {
  await writeFile(join(output, 'corner-smoke.json'), `${JSON.stringify(summary, null, 2)}\n`)
}
