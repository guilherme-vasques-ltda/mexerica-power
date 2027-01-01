// The web client end to end, on the stack of the suite (real backend, invented accounts, a scripted
// agent on a computer of its own): sign in, read a conversation, send, watch the answer arrive,
// approve, reload and sign out, at a computer's width and a phone's. `bun run test:web` builds first.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { chromium } from 'playwright-core'

import { askTask } from './approval-feedback-scenarios.ts'
import { artifacts, freePorts, installed, spawn, stop, until } from './processes.ts'
import { startStack } from './stack.ts'
import { replaceServers } from './web-test-deploys.ts'
import { gateEnds } from './web-test-gate.ts'
import { outsideImages, startOutside } from './web-test-outside.ts'

import type { Browser, Page } from 'playwright-core'

const PORT = 19600
const origin = `http://localhost:${String(PORT)}`
const photos = join(artifacts, 'web')
const secret = () => randomBytes(32).toString('hex')
/** Signs the visitor's address, from the page's server to the backend. */
const ipKey = secret()
const [outsidePort] = await freePorts(1)
/** Known once the stack is up; nobody asks for a file before. */
const storage = { url: '' }
const outside = await startOutside(outsidePort!, () => storage.url)
const stack = await startStack({
  // A backend that can be replaced while the page stays up, behind the proxy of a rolling deploy.
  redis: true,
  proxy: true,
  backendStub: {
    preload: join(import.meta.dirname, 'cli-release-stub.ts'),
    env: {
      MEXERICA_WEB: 'true',
      MEXERICA_WEB_ORIGIN: origin,
      MEXERICA_WEB_IP_KEY: ipKey,
      // As in production, the browser reads files from an HTTPS address, here with a made-up key.
      MEXERICA_FILE_TRANSFER_S3_PUBLIC_ENDPOINT: outside.origin,
      NUPHOS_FILE_TRANSFER_S3_PUBLIC_ENDPOINT: outside.origin,
      NODE_TLS_REJECT_UNAUTHORIZED: '0',
    },
  },
})

storage.url = new URL(stack.backendEnv.NUPHOS_FILE_TRANSFER_S3_ENDPOINT!).origin
// The test itself puts files there.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(stack.apiUrl + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${stack.token}` },
    body: JSON.stringify(body),
  })

  if (!response.ok) throw new Error(`${path}: ${String(response.status)} ${await response.text()}`)

  return response.json()
}

await call('PATCH', `/teams/${stack.teamId}`, { name: 'Padaria Boa Fornada' })
const titles = ['Resumo das vendas da padaria na semana', 'Cardápio de janeiro da padaria']

for (const title of titles) await askTask(stack, randomUUID(), title)
mkdirSync(photos, { recursive: true })
const [sessionsPort] = await freePorts(1)
// Its Redis, with the limited user of the recipe.
const password = secret()
const redisServer = process.env.REDIS_SERVER ?? 'redis-server'
const rules =
  'resetkeys ~mexerica:web:* resetchannels -@all +get +set +getdel +del +hset +hgetall +hdel'

spawn('web-redis', [
  ...(installed(redisServer)
    ? [redisServer]
    : ['docker', 'run', '--rm', '--network', 'host', 'redis:7.4-alpine', 'redis-server']),
  ...['--bind', '127.0.0.1', '--port', String(sessionsPort), '--save', ''],
  ...['--user', 'mexerica-web', 'on', `>${password}`, ...rules.split(' ')],
])
const webSecret = secret()
const startWeb = async () => {
  const child = spawn('web', ['bun', 'run', 'src/web-server.ts'], {
    cwd: join(import.meta.dirname, '../../apps/backend'),
    env: {
      MEXERICA_WEB: 'true',
      MEXERICA_WEB_ORIGIN: origin,
      MEXERICA_WEB_PORT: String(PORT),
      MEXERICA_WEB_FILES: join(import.meta.dirname, '../../apps/desktop/dist-web'),
      MEXERICA_WEB_API_URL: stack.apiUrl,
      MEXERICA_WEB_REDIS_URL: `redis://mexerica-web:${password}@127.0.0.1:${String(sessionsPort)}`,
      MEXERICA_WEB_SECRET: webSecret,
      MEXERICA_WEB_IP_KEY: ipKey,
      MEXERICA_WEB_API_PUBLIC_URL: 'https://api.mexerica.app',
      MEXERICA_WEB_STORAGE_ORIGIN: outside.origin,
      NODE_TLS_REJECT_UNAUTHORIZED: '0',
    },
  })

  await until('the page’s server', async () => (await fetch(origin)).ok)

  return child
}
let web = await startWeb()

async function signIn(page: Page) {
  const before = stack.signInCode(stack.email)

  await page.goto(origin)
  await page.locator('input[type=email]').fill(stack.email)
  await page.getByRole('button', { name: 'Continuar com e-mail' }).click()
  await until('a new sign-in code', async () => stack.signInCode(stack.email) !== before)
  await page.waitForTimeout(800)
  await page.keyboard.type(stack.signInCode(stack.email)!, { delay: 60 })
}

/** The terms are asked once per account. */
async function acceptTerms(page: Page) {
  const accept = page.getByRole('button', { name: 'Aceitar e continuar' })
  const tasks = page.getByRole('tab', { name: 'Trabalhos' })

  await accept.or(tasks).first().waitFor()
  if (await accept.isVisible()) {
    await page.getByText('Li e aceito os').click()
    await page.getByText('Li e aceito a Pol').click()
    await accept.click()
  }
  await tasks.click()
}

async function retryLateChannels(page: Page) {
  let requests = 0

  await page.route('**/app/channels-more-*', async (route) => {
    requests += 1
    if (requests === 1) await route.abort('failed')
    else await route.continue()
  })
  await page.waitForFunction(() =>
    Boolean(
      (window as unknown as { api?: { atlasCancelPosthogOAuth?: unknown } }).api
        ?.atlasCancelPosthogOAuth,
    ),
  )
  await page.evaluate(() => sessionStorage.setItem('mexerica.chunkReloadAt', String(Date.now())))
  const results = await page.evaluate(async () => {
    const call = (
      window as unknown as {
        api: { atlasCancelPosthogOAuth: (teamId: string) => Promise<unknown> }
      }
    ).api.atlasCancelPosthogOAuth
    const run = (name: string) =>
      call(name).then(
        () => 'ok',
        (error: unknown) => String(error),
      )

    return [await run('late-channel-test'), await run('late-channel-test')]
  })

  assert.notEqual(results[0], 'ok', 'the first late channel call meets the failed chunk')
  assert.equal(results[1], 'ok', 'the next call fetches the chunk again and runs')
  assert.equal(requests, 2, 'the retry fetches a fresh copy of the chunk')
  await page.unroute('**/app/channels-more-*')
}

async function journey(browser: Browser, name: string, row: string, phone: boolean) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    locale: 'pt-BR',
    colorScheme: 'light',
    isMobile: phone,
    hasTouch: phone,
  })
  const page = await context.newPage()
  const broken: string[] = []

  const late: string[] = []

  page.on('pageerror', (error) => broken.push(error.message))
  page.on('console', (message) => {
    if (message.text().startsWith('Loading the late channel tables')) late.push(message.text())
    if (message.text().includes('Not available in the browser') && message.type() === 'error')
      broken.push(message.text())
  })
  const photo = (step: string) => page.screenshot({ path: join(photos, `${name}-${step}.png`) })

  await signIn(page)
  await acceptTerms(page)
  await page.locator('[data-sidebar-row]').first().waitFor()
  await page.waitForTimeout(1500)
  assert.deepEqual(late, [], 'the first screen needs no late channel table')
  if (!phone) await retryLateChannels(page)
  await photo('1-list')
  await page.locator('[data-sidebar-row]').filter({ hasText: row }).first().click()
  const box = page.getByRole('textbox', { name: 'Mensagem' }).first()
  const answers = page.getByText('lista de compras de amanhã')

  await box.click()
  const earlier = await answers.count()

  await page.keyboard.type('Como estão os pedidos da padaria hoje?')
  await page.keyboard.press('Enter')
  const lengths = new Set<number>()

  // Arriving a piece at a time, the conversation is seen at several lengths before the last words.
  await until('the answer to finish', async () => {
    lengths.add((await page.locator('.workspace-desk').innerText()).length)

    return (await answers.count()) > earlier
  })
  assert.ok(lengths.size > 4, `the answer streams, saw ${String(lengths.size)} lengths`)
  await photo('2-answer')

  await box.click()
  await page.keyboard.type('Envie a lista de compras ao fornecedor.')
  await page.keyboard.press('Enter')
  const approve = page.getByRole('button', { name: 'Aprovar uma vez' }).last()

  await approve.waitFor()
  await page.waitForTimeout(1000)
  await photo('3-approval')
  await approve.click()
  const sent = page.getByText('A lista com 14 itens foi enviada').filter({ visible: true }).first()

  await sent.waitFor()
  await page.reload()
  if (phone) await page.locator('[data-sidebar-row]').filter({ hasText: row }).first().click()
  await sent.waitFor()
  await photo('4-reloaded')
  if (!phone) await gateEnds(page, photo)
  // Last of all: it leaves the conversation longer.
  else
    await replaceServers(
      stack,
      page,
      async () => {
        await page.locator('[data-sidebar-row]').filter({ hasText: row }).first().click()
        await sent.waitFor()
      },
      async () => {
        await stop(web)
        web = await startWeb()
      },
    )

  if (phone) await page.locator('.web-back').click()
  await page.locator('[data-mexerica-top-bar]').getByText('Padaria Boa Fornada').click()

  const reloaded = page.waitForEvent('load')

  await page.getByRole('menuitem', { name: 'Sair' }).click()
  await reloaded
  await page.locator('input[type=email]').waitFor()
  await photo('5-signed-out')
  assert.deepEqual(await context.cookies(), [], 'signing out leaves no cookie')
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem('mexerica.web.window-surface')),
    null,
    'signing out forgets the open conversation kept in the tab',
  )
  assert.deepEqual(broken, [], 'no error reached the page')
  await context.close()
  console.log(`web ${name}: ok`)
}

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' }),
  args: [
    `--host-resolver-rules=${outside.hosts}`,
    // The made-up sites are on this computer, where Chrome would stop them before the policy does.
    '--disable-features=LocalNetworkAccessChecks',
  ],
})

try {
  await journey(browser, 'computer', titles[0]!.slice(0, 18), false)
  await outsideImages({
    browser,
    stack,
    origin,
    outside,
    enter: async (page) => {
      await signIn(page)
      await acceptTerms(page)
    },
    photo: (name) => join(photos, `${name}.png`),
  })
  // Last: it replaces the API, whose later logs the sign-in codes are not read from.
  await journey(browser, 'phone', titles[1]!.slice(0, 12), true)
} catch (error) {
  process.exitCode = 1
  console.error(error)
} finally {
  await browser.close()
}
process.exit()
