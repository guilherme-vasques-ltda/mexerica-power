import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const output = process.argv[process.argv.indexOf('--saida') + 1]
const summary = { packaged: false, launched: false, cookieProbe: false, noAutomaticPost: false, fullRequests: null }
let fixtures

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
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
    throw new Error('Permission setup requires a disposable GitHub-hosted Mac')
  const tcc = '/Library/Application Support/com.apple.TCC/TCC.db'
  for (const name of ['Accessibility', 'ScreenCapture', 'ListenEvent', 'PostEvent']) {
    execFileSync('sudo', ['sqlite3', tcc, `insert or replace into access(service,client,client_type,auth_value,auth_reason,auth_version,flags) values('kTCCService${name}','computer.mexerica.desktop',0,2,4,1,0)`])
  }
  const child = spawn(join(contents, 'MacOS', 'Mexerica'), [], { stdio: 'ignore' })

  try {
    await setTimeout(8000)
    assert.equal(child.exitCode, null)
    assert.ok(child.pid)
    process.kill(child.pid, 0)
    summary.launched = true
  } finally {
    const exited = child.exitCode === null && child.signalCode === null ? once(child, 'exit') : null
    if (exited) {
      child.kill()
      await Promise.race([exited, setTimeout(5000)])
    }
  }
  const desktop = join(process.env.HOME, 'src', 'apps', 'desktop')

  fixtures = await mkdtemp(join(process.env.RUNNER_TEMP, 'corner-fixtures-'))
  const scratch = join(fixtures, 'private')
  await mkdir(scratch)
  for (const [script, flag] of [
    ['corner-cookies.cjs', 'cookieProbe'],
    ['corner-no-submit.cjs', 'noAutomaticPost'],
  ]) {
    const original = join(desktop, 'scripts/mexerica/prova-motor', script)
    const source = await readFile(original, 'utf8')
    const cleanup = 'rmSync(userData, { recursive: true, force: true })'
    assert.ok(source.includes(cleanup))
    const fixture = join(desktop, 'scripts/mexerica/prova-motor', `installed-${script}`)
    await writeFile(fixture, source.replace(cleanup, ''))
    const profile = await mkdtemp(join(scratch, 'preflight-'))
    try {
      execFileSync('node', [join(desktop, 'node_modules/electron/cli.js'), fixture], {
        timeout: 45_000, stdio: 'pipe', env: { ...process.env, TMPDIR: profile },
      })
      summary[flag] = true
    } catch {
      throw new Error(`Installed app preflight failed: ${flag}`)
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      await rm(fixture, { force: true })
    }
  }

  execFileSync('curl', [
    '-fsSL', '-o', join(fixtures, 'mongo.tgz'),
    'https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.17.tgz',
  ], { stdio: 'inherit' })
  execFileSync('tar', ['-xzf', join(fixtures, 'mongo.tgz'), '-C', fixtures, '--strip-components', '1'])
  execFileSync(join(fixtures, 'bin/mongod'), ['--version'], { stdio: 'ignore' })
  const source = join(process.env.HOME, 'src')
  const runner = join(source, 'scripts/e2e/skyberga-requests/corner-run.mjs')
  const stack = join(source, 'scripts/e2e/stack.ts')
  const stackCode = await readFile(stack, 'utf8')
  const first = '    computers.push(computer)'
  const storage = '    ...(await startStorage(storagePort)),'
  const replica = "  await until('MongoDB to become primary', async () => initiateReplicaSet(mongoUri))"

  assert.ok(stackCode.includes(first))
  assert.ok(stackCode.includes(storage))
  assert.ok(stackCode.includes(replica))
  await writeFile(stack, stackCode
    .replace(first, `${first}\n    if (process.env.CORNER_BENCH === '1') break`)
    .replace(storage, `    ...(process.env.CORNER_BENCH === '1' ? {} : await startStorage(storagePort)),`)
    .replace(replica, `  if (process.env.CORNER_BENCH !== '1') {\n  ${replica}\n  }`))

  await copyFile(join(here, 'corner-send-bench.mjs'), runner)
  await copyFile(join(here, 'corner-send-site.mjs'), join(source, 'scripts/e2e/skyberga-requests/corner-send-site.mjs'))
  const input = join(fixtures, 'corner-send-input')
  execFileSync('swiftc', [join(here, 'corner-send-input.swift'), '-o', input], { stdio: 'ignore' })
  try {
    execFileSync('node', ['--experimental-strip-types', runner, join(install, 'Mexerica.app')], {
      cwd: source,
      timeout: 1_500_000,
      env: {
        ...process.env,
        PATH: `${process.env.HOME}/t/node_modules/.bin:${process.env.PATH}`,
        E2E_ARTIFACTS: fixtures,
        TMPDIR: scratch,
        MONGOD: join(fixtures, 'bin/mongod'),
        CORNER_BENCH: '1',
        CORNER_SEND_INPUT: input,
      },
      stdio: 'ignore',
    })
  } finally {
    for (const name of ['corner-progress.json', 'corner-cases.json', 'corner-send-question-light.png', 'corner-send-question-dark.png'])
      await copyFile(join(fixtures, name), join(output, name)).catch(() => {})
  }
  summary.fullRequests = 'See corner-cases.json for pass, blocked and not-run counts.'
} finally {
  if (fixtures) await rm(fixtures, { recursive: true, force: true })
  await writeFile(join(output, 'corner-smoke.json'), `${JSON.stringify(summary, null, 2)}\n`)
}
