import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import { connectCdp, discoverRenderer, LOOPBACK } from '../smoke-cdp-client.mjs'

const exec = promisify(execFile)
const [app, out, mode] = process.argv.slice(2)
if (
  process.platform !== 'darwin' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  app !== '/Applications/Mexerica.app' ||
  !['enabled', 'disabled'].includes(mode)
)
  throw new Error('Expected a disposable Mac with the installed proof app')

const root = await realpath(await mkdtemp(join(process.env.RUNNER_TEMP, 'mexerica-smoke-')))
const profile = join(root, 'app-data', 'Mexerica')
const output = join(root, 'app.log')
const executable = `${app}/Contents/MacOS/Mexerica`
const matching = (line) => line.includes(executable) && line.includes(profile)
let cdp
let stage = 'profile'

try {
  await Promise.all(
    [profile, join(root, 'home'), join(root, 'session-data')].map((path) =>
      mkdir(path, { recursive: true }),
    ),
  )
  const port = await new Promise((resolve, reject) => {
    const socket = createServer()
    socket.once('error', reject)
    socket.listen(0, LOOPBACK, () => {
      const { port } = socket.address()
      socket.close((error) => (error ? reject(error) : resolve(port)))
    })
  })
  const signal = AbortSignal.timeout(90_000)
  const deadline = performance.now() + 90_000
  const enabled = mode === 'enabled' ? '1' : '0'
  stage = 'open'
  await exec(
    '/usr/bin/open',
    [
      '-n',
      '-a',
      app,
      '--stdout',
      output,
      '--stderr',
      join(root, 'errors.log'),
      '--env',
      'NUPHOS_E2E=1',
      '--env',
      `MEXERICA_SMOKE_HOME=${root}`,
      '--env',
      `MEXERICA_SKYBERGA_CHROME_PAGES=${enabled}`,
      '--env',
      `MEXERICA_SKYBERGA_CHROME_WRITE=${enabled}`,
      '--args',
      `--remote-debugging-address=${LOOPBACK}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
    ],
    { timeout: 5000 },
  )
  stage = 'profile-isolation'
  for (;;) {
    const log = await readFile(output, 'utf8').catch(() => '')
    if (
      log.includes('[user-data] smoke isolation active') &&
      log.includes(`[user-data] using ${profile}`)
    )
      break
    await delay(100, undefined, { signal })
  }

  stage = 'renderer-discovery'
  const url = await discoverRenderer({ port, signal, deadline })
  cdp = await connectCdp({ url, port, signal, deadline })
  stage = 'login'
  for (;;) {
    const reply = await cdp.send('Runtime.evaluate', {
      expression:
        'Boolean(document.querySelector(".login-surface input[type=email]")?.getBoundingClientRect().width)',
      returnByValue: true,
    })
    if (reply.result?.value === true) break
    await delay(100, undefined, { signal })
  }
  console.log(`${mode}: installed login visible after opening from the graphical session`)
} catch (error) {
  console.error(`${mode}: stopped at ${stage} (${error.name})`)
  process.exitCode = 1
} finally {
  await exec('/usr/sbin/screencapture', ['-x', join(out, `installed-${mode}.png`)], {
    timeout: 3000,
  }).catch(() => {})
  cdp?.close()
  const { stdout } = await exec('/bin/ps', ['-axo', 'pid=,command=']).catch(() => ({ stdout: '' }))
  for (const line of stdout.split('\n').filter(matching)) {
    const pid = Number(/^\s*(\d+)/u.exec(line)?.[1])
    if (pid > 1 && pid !== process.pid) {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {}
    }
  }
  await rm(root, { recursive: true, force: true })
}
