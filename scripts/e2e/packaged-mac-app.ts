// The packaged app on a Mac, opened as a person opens it and read from outside.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { credentialServices } from '../../brand/credential-services.ts'

import { artifacts, freePorts, until } from './processes.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

export const app = resolve(process.argv[2] ?? '')
export const executable = join(app, 'Contents/MacOS/Mexerica')
const { LIVE_STUB_CA: ca = '' } = process.env
const root = mkdtempSync(join(tmpdir(), 'mexerica-smoke-'))

export type Panel = {
  evaluate: <T>(expression: string) => Promise<T>
  close: () => void
}

export const shot = (name: string) =>
  spawnSync('screencapture', ['-x', join(artifacts, `${name}.png`)], { stdio: 'ignore' })

for (const directory of ['home', 'app-data/Mexerica', 'session-data'])
  mkdirSync(join(root, directory), { recursive: true, mode: 0o700 })

/** Opened as the Finder does, so macOS asks the app itself, not this script, for the microphone. */
export async function openApp(stack: Stack) {
  const [port] = await freePorts(1)
  const env = {
    NUPHOS_E2E: '1',
    MEXERICA_SMOKE_HOME: root,
    NUPHOS_API_URL: stack.apiUrl,
    NUPHOS_CLI_CONFIG: join(root, 'cli.yaml'),
    NODE_EXTRA_CA_CERTS: ca,
    ELECTRON_ENABLE_LOGGING: '1',
    MEXERICA_SKYBERGA_CHROME_PAGES: '1',
    MEXERICA_SKYBERGA_CHROME_WRITE: '1',
    MEXERICA_SKYBERGA_TIMING: '1',
  }

  execFileSync('open', [
    '-n',
    '-a',
    app,
    '--stdout',
    join(artifacts, 'app.log'),
    '--stderr',
    join(artifacts, 'app-errors.log'),
    ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
    '--args',
    '--remote-debugging-address=127.0.0.1',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${join(root, 'app-data/Mexerica')}`,
  ])
  const cdp = `http://127.0.0.1:${String(port)}`

  await until('the app', async () => (await fetch(`${cdp}/json/version`)).ok, 90_000)
  const browser = await chromium.connectOverCDP(cdp)
  let page: Page | undefined

  await until('the app window', async () => {
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('app://./index.html'))

    return page
  })
  page!.setDefaultTimeout(45_000)

  return { page: page!, cdp, browser }
}

export async function quitApp() {
  spawnSync('pkill', ['-TERM', '-f', executable])
  await until('the app to quit', async () => spawnSync('pgrep', ['-f', executable]).status !== 0)
}

/** The key as the key window leaves it: written by the app's own program, so macOS trusts it. */
export async function saveKey(stack: Stack, key: string) {
  const headers = { authorization: `Bearer ${stack.token}` }
  const me = (await (await fetch(`${stack.apiUrl}/auth/me`, { headers })).json()) as {
    user?: { id: string }
    id?: string
  }
  const account = createHash('sha256')
    .update(`${stack.apiUrl}#${me.user?.id ?? me.id ?? ''}`)
    .digest('hex')

  execFileSync(
    executable,
    [
      '-e',
      'const [, module, service, account] = process.argv; new (require(module).Entry)(service, account).setPassword("e2e-live-key")',
      join(app, 'Contents/Resources/app.asar/node_modules/@napi-rs/keyring'),
      credentialServices.provider,
      `${key}:${account}`,
    ],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 30_000 },
  )
}

/** The panel has a partition of its own, which Playwright does not list. */
export async function openPanel(cdp: string): Promise<Panel> {
  let address = ''

  await until('the Skyberga panel', async () => {
    const targets = (await (await fetch(`${cdp}/json/list`)).json()) as {
      url: string
      webSocketDebuggerUrl: string
    }[]

    address =
      targets.find(({ url }) => url.includes('skyberga-hud.html'))?.webSocketDebuggerUrl ?? ''

    return address
  })
  const socket = new WebSocket(address)
  const waiting = new Map<number, (value: unknown) => void>()
  let last = 0

  await new Promise((done, fail) => {
    socket.onopen = done
    socket.onerror = fail
  })
  socket.onmessage = ({ data }) => {
    const reply = JSON.parse(String(data)) as {
      id?: number
      result?: { result?: { value?: unknown } }
    }

    if (reply.id) waiting.get(reply.id)?.(reply.result?.result?.value)
  }

  return {
    evaluate: <T>(expression: string) =>
      new Promise<T>((done) => {
        const id = ++last

        waiting.set(id, (value) => done(value as T))
        socket.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
          }),
        )
      }),
    close: () => socket.close(),
  }
}

/** Puts an app in front and waits for macOS to say it is. */
export async function bring(name: string, bundleId: string) {
  await until(`${bundleId} in front`, async () => {
    execFileSync('open', ['-a', name])
    await new Promise((done) => setTimeout(done, 500))
    const front = execFileSync('lsappinfo', ['front'], { encoding: 'utf8' }).trim()

    return execFileSync('lsappinfo', ['info', '-only', 'bundleid', front], {
      encoding: 'utf8',
    }).includes(bundleId)
  })
}
