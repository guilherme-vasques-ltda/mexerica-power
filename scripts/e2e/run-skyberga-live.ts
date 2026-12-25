// `node --experimental-strip-types scripts/e2e/run-skyberga-live.ts <Mexerica.app>` on a Mac made
// ready by skyberga-live-mac.sh: the packaged app in front, one click on Live, a voice in the
// microphone and an answer in the panel, with no question on the way, for each provider. A protected
// app pauses Live and leaving it brings Live back. Then the app opens again and Live is still
// allowed. The providers are live-provider-stub.ts; nothing is billed.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { credentialServices } from '../../brand/credential-services.ts'

import { signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

const app = resolve(process.argv[2] ?? '')
const { LIVE_STUB_LOG: stubLog = '', LIVE_STUB_CA: ca = '', LIVE_VOICE: voice = '' } = process.env
const executable = join(app, 'Contents/MacOS/Mexerica')
const CONFIG = {
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: false,
  maxFps: 0,
}
const KEYS = {
  gemini_live: 'SKYBERGA_GEMINI_LIVE_API_KEY',
  openai_live: 'SKYBERGA_OPENAI_REALTIME_API_KEY',
}

type Provider = keyof typeof KEYS
const root = mkdtempSync(join(tmpdir(), 'mexerica-smoke-'))
const say = (line: string) => console.log(`[live] ${line}`)
const shot = (name: string) =>
  spawnSync('screencapture', ['-x', join(artifacts, `${name}.png`)], { stdio: 'ignore' })

type Settings = {
  enabled: boolean
  liveConsent?: boolean
  liveConfig?: { provider: string } | null
}
type Panel = {
  evaluate: <T>(expression: string) => Promise<T>
  close: () => void
}

for (const directory of ['home', 'app-data/Mexerica', 'session-data'])
  mkdirSync(join(root, directory), { recursive: true, mode: 0o700 })

/** Opened as the Finder does, so macOS asks the app itself, not this script, for the microphone. */
async function openApp(stack: Stack) {
  const [port] = await freePorts(1)
  const env = {
    NUPHOS_E2E: '1',
    MEXERICA_SMOKE_HOME: root,
    NUPHOS_API_URL: stack.apiUrl,
    NUPHOS_CLI_CONFIG: join(root, 'cli.yaml'),
    NODE_EXTRA_CA_CERTS: ca,
    ELECTRON_ENABLE_LOGGING: '1',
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

async function quitApp() {
  spawnSync('pkill', ['-TERM', '-f', executable])
  await until('the app to quit', async () => spawnSync('pgrep', ['-f', executable]).status !== 0)
}

/** The key as the key window leaves it: written by the app's own program, so macOS trusts it. */
async function saveKey(stack: Stack, key: string) {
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
async function openPanel(cdp: string): Promise<Panel> {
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

const settingsOf = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { mexericaSkyberga: { settings: { load: () => Promise<unknown> } } }
    ).mexericaSkyberga.settings.load(),
  ) as Promise<Settings>

const events = () =>
  (existsSync(stubLog) ? readFileSync(stubLog, 'utf8') : '')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { provider: Provider | null; event: string })
const reached = (by: Provider, name: string) =>
  events().some(({ provider, event }) => provider === by && event === name)

async function savePanel(panel: Panel) {
  const html = await panel.evaluate<string>('document.body.innerHTML')

  writeFileSync(join(artifacts, 'panel.html'), html)
  writeFileSync(join(artifacts, 'panel.txt'), await textOf(panel))
}

async function startLive(cdp: string): Promise<Panel> {
  const panel = await openPanel(cdp)

  try {
    // The bar starts folded and shrinks by itself: the pointer wakes it and Show more opens it.
    await until('the Live button', () =>
      panel.evaluate(`(() => {
        const bar = document.querySelector('[data-skyberga-hud]')

        bar?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
        bar?.querySelector('[data-skyberga-bar] button[aria-expanded="false"]')?.click()

        return !!document.querySelector('[data-live-entry="off"]:not([disabled])')
      })()`),
    )
  } catch (error) {
    await savePanel(panel)
    throw error
  }
  await panel.evaluate(`document.querySelector('[data-live-entry]').click()`)
  say('clicked Live once')

  return panel
}

const textOf = (panel: Panel) => panel.evaluate<string>('document.body.innerText')

/** The server offers Skyberga once it has seen this Mac, which follows the sign-in by a moment. */
async function openSkyberga(page: Page) {
  let last = ''

  await until(
    'Skyberga to open',
    async () => {
      await page.locator('[data-skyberga-entry]').click()
      await page.waitForTimeout(4_000)
      const now = await page.evaluate(async () => {
        const { session, host } = (
          window as unknown as {
            mexericaSkyberga: {
              session: { getSnapshot: () => Promise<{ state: string } | null> }
              host: { availability: () => Promise<string> }
            }
          }
        ).mexericaSkyberga
        const snapshot = await session.getSnapshot()

        return snapshot && snapshot.state !== 'stopped' ? 'open' : host.availability()
      })

      if (now !== last) say(`Skyberga: ${now}`)
      last = now

      return now === 'open'
    },
    120_000,
  )
}

/** A Bot is made with the computers the server has seen by then, so this Mac has to be one. */
async function macSeen(stack: Stack) {
  await until('the server to see this Mac', async () => {
    const response = await fetch(`${stack.apiUrl}/agent/devices`, {
      headers: { authorization: `Bearer ${stack.token}` },
    })
    const answer = await response.text()

    writeFileSync(join(artifacts, 'devices.json'), answer)
    const { devices } = JSON.parse(answer) as {
      devices: { deviceId: string; online?: boolean }[]
    }

    return devices.some(
      ({ deviceId, online }) => online && !stack.agentDeviceIds().includes(deviceId),
    )
  })
}

async function createBot(page: Page) {
  await page.getByRole('button', { name: /^Criar do zero/ }).click()
  await page.getByRole('textbox', { name: 'Nome do Bot' }).fill('Bot fictício')
  await page.getByRole('button', { name: 'Criar', exact: true }).click()
  await page.locator('[contenteditable=true]:visible').first().waitFor()
}

/** Skyberga is no window of its own: the one in front stays in front while the panel is used. */
async function bring(name: string, bundleId: string) {
  await until(`${bundleId} in front`, async () => {
    execFileSync('open', ['-a', name])
    await new Promise((done) => setTimeout(done, 500))
    const front = execFileSync('lsappinfo', ['front'], { encoding: 'utf8' }).trim()

    return execFileSync('lsappinfo', ['info', '-only', 'bundleid', front], {
      encoding: 'utf8',
    }).includes(bundleId)
  })
}

async function talk(page: Page, cdp: string, provider: Provider) {
  // What choosing the provider in Settings saves; allowing Live is not asked for.
  const saved = (await page.evaluate(
    (liveConfig) =>
      (
        window as unknown as {
          mexericaSkyberga: { settings: { update: (patch: object) => Promise<unknown> } }
        }
      ).mexericaSkyberga.settings.update({ enabled: true, liveConfig }),
    { ...CONFIG, provider },
  )) as Settings

  if (saved.liveConsent !== true) throw new Error('Choosing the provider did not allow Live')
  await bring(app, 'computer.mexerica.desktop')
  const panel = await startLive(cdp)
  const listening = () =>
    panel.evaluate(`!!document.querySelector('[data-live-state="listening"]')`)

  try {
    await until('Live on the air', listening)
    say(`${provider}: listening after that one click, with Mexerica in front`)
    shot(`${provider}-listening`)
    const spoken = spawnSync('afplay', [voice])

    if (spoken.status !== 0) throw new Error('The test voice did not play')
    await until('the provider to hear the voice', async () => reached(provider, 'heard'), 20_000)
    await until('the answer in the panel', async () =>
      (await textOf(panel)).includes('E2E spoken answer'),
    )
    await until('the end of the answer', async () => reached(provider, 'answered'), 20_000)
    say(`${provider}: the voice was heard and its answer is in the panel`)
    const chat = await page.evaluate(() => document.body.innerText)

    if (chat.includes('E2E spoken')) throw new Error('Something said to Live is in the Bot chat')
    await until('Live to listen again', listening)
    await bring('Passwords', 'com.apple.Passwords')
    await until('the pause in a protected app', () =>
      panel.evaluate(`!!document.querySelector('[data-live-pause="protected_app"]')`),
    )
    await bring(app, 'computer.mexerica.desktop')
    await until('Live to come back by itself', listening)
    say(`${provider}: paused in Passwords and came back with no click`)
    await panel.evaluate(`document.querySelector('[data-live-entry="on"]').click()`)
  } finally {
    await savePanel(panel)
    shot(`${provider}-last`)
    panel.close()
  }
}

let failed = false

try {
  if (!existsSync(executable)) throw new Error('Give the path of the packaged app')
  const stack = await startStack()

  for (const key of Object.values(KEYS)) await saveKey(stack, key)
  let { page, cdp, browser } = await openApp(stack)

  await signIn(page, stack)
  await macSeen(stack)
  await createBot(page)
  say('signed in, with a Bot conversation on the screen')
  await openSkyberga(page)
  for (const provider of Object.keys(KEYS) as Provider[]) await talk(page, cdp, provider)

  await browser.close().catch(() => {})
  await quitApp()
  ;({ page, cdp, browser } = await openApp(stack))
  await page.locator('[data-skyberga-entry]').waitFor()
  const again = await settingsOf(page)

  if (!again.enabled || !again.liveConsent || again.liveConfig?.provider !== 'openai_live')
    throw new Error('The Live choice was forgotten when the app closed')
  say('the choice is still there after the app opened again')
} catch (error) {
  console.error(error)
  shot('failure')
  failed = true
} finally {
  spawnSync('pkill', ['-KILL', '-f', executable])
  await stopAll()
}
process.exit(failed ? 1 : 0)
