import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import { assertLoopbackOnly, backendEnv } from './backend-env.ts'
import { signIn } from './desktop-sign-in.ts'
import { openProofChrome } from './installed-proof-chrome.mts'
import { startKnownClick } from './installed-known-click.mts'
import { initiateReplicaSet, startMongo } from './mongo.ts'
import { openApp, quitApp } from './packaged-mac-app.ts'
import { freePorts, signInCode, spawn, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'

import type { BrowserContext, Page } from 'playwright-core'
import type { Stack } from './stack.ts'

const app = '/Applications/Mexerica.app'
const exec = promisify(execFile)
const out = resolve(process.argv[3] ?? '')
assert.equal(process.platform, 'darwin')
assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.argv[2], app)
const extension = join(app, 'Contents/Resources/chrome-extension')
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'))
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/[a-f\d]/gu, (digit) => 'abcdefghijklmnop'[Number.parseInt(digit, 16)])
const profile = await mkdtemp(join(process.env.RUNNER_TEMP!, 'mexerica-chrome-proof-'))
let browser: BrowserContext | undefined
let stopChrome: (() => Promise<void>) | undefined
let desktop: Page | undefined
let launched = false
let closeKnown: (() => void) | undefined
let step = 'local backend'

async function localAccount() {
  const [mongoPort, apiPort] = await freePorts(2)
  const mongoUri = startMongo(mongoPort)
  const apiUrl = `http://127.0.0.1:${apiPort}`
  await until('MongoDB primary', async () => initiateReplicaSet(mongoUri))
  spawn('backend', ['bun', 'run', 'src/index.ts'], {
    cwd: resolve(import.meta.dirname, '../../apps/backend'),
    env: backendEnv(apiPort, apiUrl, mongoUri),
  })
  await until('local backend ready', async () => (await fetch(`${apiUrl}/health/ready`)).ok)
  await assertLoopbackOnly(apiPort)
  const email = `skyberga-chrome-${Date.now()}@example.com`
  let token = ''
  const post = async (path: string, body: unknown) => {
    const response = await fetch(apiUrl + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    })
    assert(response.ok, `Local fixture ${path} failed (${response.status})`)
    return response.json()
  }
  await post('/auth/email/request-code', { email })
  await until('fixture sign-in code', async () => signInCode(email))
  token = (await post('/auth/email/verify-code', { email, code: signInCode(email) })).token
  const team = await post('/teams', { name: 'E2E' })
  return { apiUrl, email, signInCode, teamId: team.team.id } as Stack
}

try {
  const known = process.env.CHROME_PROOF_KNOWN === '1'
  const stack = known
    ? await startStack({
        backendStub: {
          preload: resolve(import.meta.dirname, 'cli-release-stub.ts'),
          env: { LINEAR_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64') },
        },
      })
    : await localAccount()
  step = 'installed sign-in'
  launched = true
  const { page, cdp } = await openApp(stack)
  desktop = page
  await signIn(page, stack)
  console.log('Signed in through the installed app using the local fixture.')

  step = 'settings search'
  await page
    .getByRole('button', { name: /^(Pesquisar|Search)$/u })
    .first()
    .click()
  const search = page.getByRole('dialog').getByRole('combobox')
  await search.fill('Configurações')
  step = 'settings result'
  await page
    .getByRole('listbox', { name: 'Páginas e ações' })
    .getByRole('option', { name: /^Configurações Ações/u })
    .click()
  step = 'Skyberga bridge'
  const bridge = await page.evaluate(() => {
    const api = Reflect.get(window, 'mexericaSkyberga')
    return {
      present: Boolean(api),
      settings: typeof api?.settings?.load === 'function',
      availability: typeof api?.host?.availability === 'function',
      resize: typeof api?.resizeContent === 'function',
    }
  })
  console.log('Skyberga app bridge:', JSON.stringify(bridge))
  assert(bridge.present)
  step = 'Skyberga settings section'
  await page.getByText('Completo', { exact: true }).click()
  await page.getByRole('searchbox', { name: 'Pesquisar nas configurações' }).fill('Skyberga')
  await page.getByRole('button', { name: 'Skyberga', exact: true }).click()
  step = 'Skyberga enabled'
  const skyberga = page.getByRole('switch', { name: 'Usar o Skyberga neste Mac' })
  if (!(await skyberga.isChecked())) await skyberga.click()
  for (const dismiss of await page.getByRole('button', { name: 'Dispensar', exact: true }).all())
    await dismiss.click()
  step = 'Chrome access switch'
  const available = await page.evaluate(async () => {
    const api = Reflect.get(window, 'mexericaSkyberga')
    return (await api?.settings?.chromePages?.state())?.available === true
  })
  assert(available, 'The installed app must offer Chrome access from its main process')
  const access = page.getByRole('switch', { name: 'A Skyberga pode usar as páginas pelo Chrome' })
  assert.equal(await access.isChecked(), false)
  step = 'open the Chrome access switch'
  await access.click()
  step = 'first-use dialog'
  const dialog = page.getByRole('dialog', { name: 'Usar páginas pelo Chrome' })
  await dialog.getByText('Só os sites escolhidos', { exact: true }).waitFor()
  await dialog.getByText('Todos os sites', { exact: true }).waitFor()
  await dialog.screenshot({
    path: join(out, 'chrome-primeira-vez-instalada.png'),
    animations: 'disabled',
  })
  console.log('The real first-use dialog offered both scopes.')
  step = 'open Chrome'
  const chrome = await openProofChrome(profile, extension, extensionId)
  browser = chrome.context
  stopChrome = chrome.stop
  const popup = await browser.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  const activateApp = async () => {
    await exec('/usr/bin/open', ['-a', app], { timeout: 5000 })
    await page.waitForFunction(() => document.hasFocus())
  }
  const pairPopup = async (view: Page) => {
    step = 'activate Mexerica at the macOS level'
    await activateApp()
    step = 'copy the invitation from the first-use dialog'
    const proceed = dialog.getByRole('button', { name: 'Continuar no Chrome' })
    await proceed.press('Enter')
    step = 'finish creating the invitation'
    await Promise.race([
      dialog.waitFor({ state: 'hidden' }),
      dialog
        .getByRole('alert')
        .waitFor({ state: 'visible' })
        .then(() => {
          throw new Error('Invitation was refused after the visible button was pressed')
        }),
    ])
    step = 'paste the invitation in the Chrome popup'
    await view.bringToFront()
    await view.keyboard.press('Meta+V')
  }
  await pairPopup(popup)
  const permission = popup.getByRole('switch', {
    name: 'A Skyberga pode usar as páginas pelo Chrome',
  })
  await permission.waitFor()
  if (!(await permission.isChecked())) await permission.click()
  await popup.getByText('Só os sites escolhidos', { exact: true }).waitFor()
  await popup.getByText('Todos os sites', { exact: true }).waitFor()
  await popup.locator('body').screenshot({ path: join(out, 'chrome-popup-instalado.png') })
  console.log('The popup from the installed app extension is rendered in Chrome.')

  const connected = (view: Page) =>
    view.evaluate(async () => {
      const api = Reflect.get(globalThis, 'chrome')
      return (await api.runtime.sendMessage({ type: 'page-permission' })).connected === true
    })
  assert.equal(await connected(popup), true)
  let reopened = popup
  if (!known) {
    step = 'close every Chrome window and reopen after worker idle'
    for (const tab of browser.pages()) await tab.close()
    await delay(32_000)
    console.log(`After closing all windows: browser connected=${chrome.isConnected()}`)
    step = 'open a new Google Chrome window'
    reopened = await chrome.openWindow('about:blank')
    await reopened.goto(`chrome-extension://${extensionId}/popup.html`)
    step = 'check pairing in the reopened window'
    const linkState = await reopened.evaluate(async () => {
      const api = Reflect.get(globalThis, 'chrome')
      if (typeof api?.runtime?.sendMessage !== 'function') return 'no-runtime'
      try {
        const result = await api.runtime.sendMessage({ type: 'page-permission' })
        return result?.connected === true ? 'connected' : 'disconnected'
      } catch {
        return 'no-worker-reply'
      }
    })
    console.log(`Reopened Chrome extension state: ${linkState}`)
    assert.equal(linkState, 'connected')
    console.log('Chrome stayed paired after closing all its windows and reopening.')
  }

  step = 'disable from the installed app'
  await activateApp()
  assert.equal(await access.isChecked(), true)
  await access.press('Space')
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('[role=\"switch\"]')).some(
      (item) =>
        item.getAttribute('aria-label') === 'A Skyberga pode usar as páginas pelo Chrome' &&
        item.getAttribute('aria-checked') === 'false',
    ),
  )
  await until('extension disconnected', async () => !(await connected(reopened)))
  console.log('The installed app disconnected Chrome without uninstalling the extension.')

  if (known) {
    step = 'open the known request fixture'
    await page.getByText('Voltar para o app', { exact: true }).click()
    const fixture = await startKnownClick(page, cdp, stack, reopened)
    closeKnown = fixture.close
    step = 'known request with the extension off'
    await fixture.run('desktop')

    step = 'reopen Chrome settings for the known request'
    await activateApp()
    await page.keyboard.press('Meta+,')
    await page.getByRole('button', { name: 'Skyberga', exact: true }).click()
    await access.press('Space')
    await pairPopup(reopened)
    await until('extension reconnected', async () => connected(reopened))
    await fixture.tab.bringToFront()
    const enabled = await reopened.evaluate(async () => {
      const api = Reflect.get(globalThis, 'chrome')
      return (
        (await api.runtime.sendMessage({ type: 'page-permission', change: { addOpenSite: true } }))
          .enabled === true
      )
    })
    assert(enabled, 'The extension must select the local fixture page before the request')
    step = 'known request with the extension on'
    await fixture.run('chrome-extension')
    console.log('Both paths produced exactly one effect on the invented site.')
    process.exitCode = 0
  } else {
    step = 'open the same Chrome access switch again'
    await access.press('Space')
    await pairPopup(reopened)
    await until('extension reconnected', async () => connected(reopened))
    console.log('The same installed extension paired again through the real settings dialog.')
  }
} catch (error) {
  console.error(
    `Installed proof stopped at: ${step} (${error instanceof Error ? error.name : 'error'})`,
  )
  if (desktop && step !== 'installed sign-in')
    await desktop
      .screenshot({
        path: join(out, 'chrome-prechecagem.png'),
        mask: [desktop.locator('input'), desktop.getByText(/skyberga-chrome-\d+@example\.com/u)],
      })
      .catch(() => {})
  process.exitCode = 1
} finally {
  closeKnown?.()
  await stopChrome?.().catch(() => {})
  if (launched) await quitApp().catch(() => {})
  await stopAll().catch(() => {})
  await rm(profile, { recursive: true, force: true })
}
