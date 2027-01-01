import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core')
const origin = 'http://127.0.0.1:52396'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const context = await browser.newContext({ viewport: { width: 1024, height: 760 } })
const external = []
const pageErrors = []
const screenshotDir = process.env.SCREENSHOT_DIR

await context.route('**/*', async (route) => {
  const url = new URL(route.request().url())

  if (url.hostname === '127.0.0.1' && url.port === '52396') return route.continue()
  external.push(url.href)

  return route.abort()
})

const page = await context.newPage()
page.on('pageerror', (error) => pageErrors.push(error.message))
const go = async (params) => {
  await page.goto(`${origin}/${params ? `?${params}` : ''}`)
  await page.waitForLoadState('networkidle')
  await page.getByTestId('billing-screen').waitFor()
}
const button = (name) => page.getByRole('button', { name, exact: true })
const screen = page.getByTestId('billing-screen')
const capture = async (name) => {
  if (!screenshotDir) return
  await mkdir(screenshotDir, { recursive: true })
  await screen.screenshot({ path: join(screenshotDir, name), animations: 'disabled' })
}

try {
  for (const id of ['choose', 'plan', 'credits', 'add-person']) {
    for (const theme of ['light', 'dark']) {
      await go(
        `screen=${id}${id === 'choose' ? '&audience=business' : ''}&theme=${theme}&lang=pt-BR`,
      )
      await screen.getByRole('heading').first().waitFor()
      await capture(`billing-${id}-${theme}.png`)
    }
  }

  await go('screen=choose&audience=business&currency=USD&quote=loading')
  const continueButton = button('Continue')
  assert.equal(await continueButton.isDisabled(), true)
  assert.equal(await screen.locator('span[role="status"]').innerText(), 'Loading…')
  assert.equal(await screen.getByRole('group', { name: 'People' }).count(), 1)
  await button('Increase people').click()
  assert.equal(await screen.locator('output').innerText(), '4')
  const interval = screen.getByRole('radio', { name: 'Yearly' })
  await interval.click()
  assert.equal(await continueButton.isDisabled(), true)
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="billing-screen"]')?.textContent?.includes('21.25'),
  )
  assert.equal(await continueButton.isDisabled(), false)

  await go('screen=choose&currency=USD&lang=pt-BR')
  assert.match(await screen.innerText(), /US\$/)
  await go('screen=plan&status=active')
  await screen.getByText('Active', { exact: true }).waitFor()
  assert.match(await screen.innerText(), /4\s*\/\s*4/)
  await go('screen=plan&status=payment_due')
  await screen.getByText('Payment due', { exact: true }).waitFor()
  await go('screen=plan&status=suspended')
  await screen.getByText('Suspended', { exact: true }).waitFor()
  await go('screen=plan&status=ending')
  await screen.getByText('Ending', { exact: true }).waitFor()

  for (const [level, notice] of [
    ['normal', null],
    ['low', 'Low on credits'],
    ['very_low', 'Very low on credits'],
    ['empty', 'No credits left'],
  ]) {
    await go(`screen=credits&credits=${level}`)
    if (notice) await screen.getByText(notice, { exact: true }).first().waitFor()
    else assert.equal(await screen.getByText('No credits left', { exact: true }).count(), 0)
    if (level === 'empty') {
      await screen.getByText('Buy more credits, use your own AI, or wait for renewal.').waitFor()
      await screen.getByText('Your conversations and files stay available.').waitFor()
      await screen.getByRole('button', { name: 'Use your own AI' }).waitFor()
    }
  }

  await go('screen=credits')
  const topUp = screen.getByRole('switch', { name: 'Automatic top-up' })
  assert.equal(await topUp.isDisabled(), true)
  assert.equal(await topUp.getAttribute('aria-checked'), 'false')
  await topUp.click({ force: true })
  assert.equal(await topUp.getAttribute('aria-checked'), 'false')
  assert.equal(await screen.getByRole('button', { name: /Buy credits/ }).count(), 3)
  await go('screen=credits&limit=small')
  const topUpWithLimit = screen.getByRole('switch', { name: 'Automatic top-up' })
  assert.equal(await topUpWithLimit.isDisabled(), false)
  await topUpWithLimit.click()
  assert.equal(await topUpWithLimit.getAttribute('aria-checked'), 'true')

  await go('screen=credits&role=member&credits=empty')
  assert.equal(await screen.getByRole('button', { name: /Buy credits/ }).count(), 0)
  assert.equal(await screen.getByRole('switch', { name: 'Automatic top-up' }).count(), 0)
  assert.match(await screen.innerText(), /Only workspace administrators can buy credit packs/)
  await go('screen=choose&role=member')
  assert.equal(await button('Continue').count(), 0)
  assert.match(await screen.innerText(), /Only administrators can change the plan or add a person/)

  await go('screen=plan&status=active')
  await screen.getByRole('button', { name: 'Add a person', exact: true }).click()
  await screen.getByRole('heading', { name: 'Add a person' }).waitFor()
  assert.match(await screen.innerText(), /32\.80/)
  await screen.getByRole('button', { name: 'Confirm adding a person' }).waitFor()
  await screen.getByRole('button', { name: 'Confirm adding a person' }).click()
  await screen.getByRole('heading', { name: 'Your plan' }).waitFor()
  await go('screen=add-person')
  assert.match(await screen.innerText(), /32\.80/)
  await go('screen=add-person&role=member')
  assert.equal(await screen.getByRole('button', { name: 'Confirm adding a person' }).count(), 0)
  await go('screen=add-person&quote=loading')
  assert.equal(
    await screen.getByRole('button', { name: 'Confirm adding a person' }).isDisabled(),
    true,
  )

  await page.setViewportSize({ width: 360, height: 740 })
  await go('screen=credits&currency=USD&lang=ur&style=classic&theme=light&credits=empty')
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl')
  assert.equal(await page.locator('html').getAttribute('data-mexerica-style'), 'classic')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(pageErrors, [])
  assert.deepEqual(external, [])
  assert.equal(context.pages().length, 1)
  console.log(
    'Billing preview fixture passed all screens, states, roles, quote loading, RTL and no external requests.',
  )
} finally {
  await browser.close()
}
