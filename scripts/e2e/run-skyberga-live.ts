// `node --experimental-strip-types scripts/e2e/run-skyberga-live.ts <Mexerica.app>`, on a Mac made
// ready by skyberga-live-mac.sh. Each step says what it proves. The providers are
// live-provider-stub.ts, so nothing is billed.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { fromScratch, signIn } from './desktop-sign-in.ts'
import {
  app,
  bring,
  executable,
  openApp,
  openPanel,
  quitApp,
  saveKey,
  shot,
} from './packaged-mac-app.ts'
import { artifacts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'

import type { Panel } from './packaged-mac-app.ts'
import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

const { LIVE_STUB_LOG: stubLog = '', LIVE_VOICE: voice = 'Hello' } = process.env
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
const say = (line: string) => console.log(`[live] ${line}`)

type Settings = {
  enabled: boolean
  liveConsent?: boolean
  liveConfig?: { provider: string } | null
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
    .map((line) => JSON.parse(line) as { at: number; provider: Provider | null; event: string })
const times = (by: Provider, name: string) =>
  events().flatMap(({ at, provider, event }) => (provider === by && event === name ? [at] : []))
const reached = (by: Provider, name: string) => times(by, name).length > 0

/** Straight to the virtual microphone: macOS cancels what the usual output plays. */
function speak() {
  if (spawnSync('say', ['-a', 'BlackHole 2ch', voice]).status !== 0)
    throw new Error('The test voice did not play')
}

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
  await fromScratch(page)
  await page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Bot fictício')
  await page.getByRole('button', { name: 'Criar', exact: true }).click()
  await page.locator('[contenteditable=true]:visible').first().waitFor()
}

async function talk(stack: Stack, page: Page, cdp: string, provider: Provider) {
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
    speak()
    await until('the provider to hear the voice', async () => reached(provider, 'heard'), 20_000)
    await until('the answer in the panel', async () =>
      (await textOf(panel)).includes('E2E spoken answer'),
    )
    await until('the end of the answer', async () => reached(provider, 'answered'), 20_000)
    say(`${provider}: the voice was heard and its answer is in the panel`)
    const chat = await page.evaluate(() => document.body.innerText)

    if (chat.includes('E2E spoken')) throw new Error('Something said to Live is in the Bot chat')
    // The voice went on over that answer, and the end of the phrase may get one more.
    await new Promise((done) => setTimeout(done, 6_000))
    await until('Live to listen again', listening)
    say(`${provider}: listening again after the voice talked over the answer`)
    const before = times(provider, 'answered').length

    speak()
    await until(
      'an answer to the second phrase',
      async () => times(provider, 'answered').length > before,
      20_000,
    )
    await until('the second answer to end', listening)
    const spoken = Date.now() - (times(provider, 'answered').at(-1) ?? 0)

    if (spoken < 2_000) throw new Error(`Only ${String(spoken)} ms of a 3 s answer were spoken`)
    say(`${provider}: a 3 s answer sent all at once was spoken for ${String(spoken)} ms`)
    await bring('Passwords', 'com.apple.Passwords')
    await until('the pause in a protected app', () =>
      // Passwords opens locked, with the cursor in its password field.
      panel.evaluate(
        `!!document.querySelector('[data-live-pause="protected_app"], [data-live-pause="secure_input"]')`,
      ),
    )
    await bring(app, 'computer.mexerica.desktop')
    await until('Live to come back by itself', listening)
    say(`${provider}: paused in Passwords and came back with no click`)
    await stack.freezeBackend(async () => {
      await until('the pause for the lost connection', () =>
        panel.evaluate(`!!document.querySelector('[data-live-pause]')`),
      )
      await bring('Passwords', 'com.apple.Passwords')
    })
    await bring(app, 'computer.mexerica.desktop')
    await until('Live to come back with the connection', listening)
    say(`${provider}: lost the connection, went to Passwords and came back with no click`)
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
  const { page, cdp, browser } = await openApp(stack)

  await signIn(page, stack)
  await macSeen(stack)
  await createBot(page)
  say('signed in, with a Bot conversation on the screen')
  await openSkyberga(page)
  for (const provider of Object.keys(KEYS) as Provider[]) await talk(stack, page, cdp, provider)

  await browser.close().catch(() => {})
  await quitApp()
  const { page: reopened } = await openApp(stack)

  await reopened.locator('[data-skyberga-entry]').waitFor()
  const again = await settingsOf(reopened)

  if (!again.enabled || !again.liveConsent || again.liveConfig?.provider !== 'openai_live')
    throw new Error('The Live choice was forgotten when the app closed')
  say('the choice is still there after the app opened again')
} catch (error) {
  console.error(error)
  shot('failure')
  // Where the sound helper is standing, when it is what stopped answering.
  const [helper] = spawnSync('pgrep', ['-f', 'skyberga-live-audio'], {
    encoding: 'utf8',
  }).stdout.split('\n')

  if (helper) spawnSync('sample', [helper, '2', '-file', join(artifacts, 'audio-helper.txt')])
  failed = true
} finally {
  spawnSync('pkill', ['-KILL', '-f', executable])
  await stopAll()
}
process.exit(failed ? 1 : 0)
