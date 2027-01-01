import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core')
const origin = 'http://127.0.0.1:52396'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
})
const context = await browser.newContext({ viewport: { width: 1024, height: 720 } })
const external = []

await context.route('**/*', async (route) => {
  const url = route.request().url()

  if (new URL(url).origin === origin) return route.continue()
  external.push(url)

  return route.abort()
})
const page = await context.newPage()
const pageErrors = []
const screenshotDir = process.env.SCREENSHOT_DIR

page.on('pageerror', (error) => pageErrors.push(error.message))
const go = async (params) => {
  await page.goto(`${origin}/${params ? `?${params}` : ''}`)
  await page.waitForLoadState('networkidle')
  await page.locator('main section').first().waitFor()
}
const button = (name) => page.getByRole('button', { name, exact: true })
const buy = () => button('Buy Box')
const confirm = () => button('Confirm offer')
const dialog = page.getByRole('dialog')
const cloud = page.getByRole('region', { name: 'Mexerica Cloud' })
const shot = async (name) => {
  if (!screenshotDir) return
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: join(screenshotDir, name), animations: 'disabled' })
}

try {
  await go('scenario=changed')
  assert.match(await cloud.innerText(), /BRL\s+4\.56/)
  await buy().focus()
  await page.keyboard.press('Enter')
  await confirm().waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await buy().evaluate((element) => element === document.activeElement), true)
  await buy().click()
  await confirm().click()
  await dialog.waitFor({ state: 'hidden' })
  await cloud.getByText('The offer changed. Check the new price before confirming.').waitFor()
  assert.match(await cloud.innerText(), /BRL\s+5\.56/)
  assert.equal(await cloud.getByText('Awaiting payment').count(), 0)
  await shot('cloud-price-reconfirmation.png')
  await button('Review offer').click()
  assert.match(await dialog.innerText(), /BRL\s+5\.56/)
  await confirm().click()
  await cloud.getByText('Awaiting payment').waitFor()
  assert.equal(await buy().count(), 0)
  assert.equal(
    await cloud.getByRole('heading').evaluate((element) => element === document.activeElement),
    true,
  )

  await go('scenario=lostStock&currency=USD&theme=light')
  assert.match(await cloud.innerText(), /USD\s+1\.23/)
  await buy().click()
  await confirm().click()
  await cloud.getByText('No Box available right now.').waitFor()
  assert.equal(await buy().count(), 0)
  for (const [scenario, message] of [
    ['stock', 'No Box available right now.'],
    ['region', 'Mexerica Cloud is not available in this region.'],
    ['permission', 'Ask a team administrator to buy a Box.'],
    ['ai', 'Connect compatible AI first.'],
    ['unverified', 'No confirmed offer right now.'],
  ]) {
    await go(`scenario=${scenario}`)
    await cloud.getByText(message, { exact: true }).waitFor()
    assert.equal(await buy().count(), 0, scenario)
  }
  await go('scenario=hidden')
  assert.equal(await cloud.count(), 0)
  await page.getByText('No computers available to this team yet.').waitFor()
  await go('scenario=legacy')
  assert.equal(await cloud.count(), 0)
  await page.getByRole('listitem').getByText('Demo Box').waitFor()
  assert.equal(await page.getByRole('listitem').getByText('Mexerica Cloud').count(), 0)

  for (const [scenario, message] of [
    ['awaitingPayment', 'Awaiting payment'],
    ['confirmingPayment', 'Confirming payment'],
    ['preparing', 'Preparing your Box'],
    ['active', 'Subscription active'],
    ['blocked', 'Activation needs help'],
    ['renewalDue', 'Renewal payment pending'],
    ['suspended', 'Suspended'],
    ['ending', 'Subscription ending'],
    ['ended', 'Subscription ended'],
  ]) {
    await go(`scenario=${scenario}&theme=light`)
    await cloud.getByText(message, { exact: true }).waitFor()
    assert.equal(await buy().count(), 0, scenario)
    if (scenario === 'active') {
      await cloud.getByText(/Renews on/).waitFor()
      assert.equal(await cloud.getByText('Your Box is ready').count(), 0)
      await page.getByRole('listitem').getByText('Online', { exact: true }).waitFor()
    }
    if (scenario === 'suspended') {
      const row = page.getByRole('listitem')

      await row.getByText('Suspended', { exact: true }).waitFor()
      assert.equal(await row.getByRole('button').count(), 0)
      assert.equal(await row.getByRole('meter').count(), 0)
      await cloud.getByText('Support', { exact: true }).click()
      await cloud.getByText(/exporting your data/).waitFor()
      await shot('cloud-suspended.png')
    }
    if (scenario === 'ending') await cloud.getByText(/Period ends on/).waitFor()
  }

  await page.setViewportSize({ width: 360, height: 740 })
  await go('currency=USD&lang=ur&style=classic')
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl')
  assert.equal(await page.locator('html').getAttribute('data-mexerica-style'), 'classic')
  assert.match(await cloud.innerText(), /USD/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await shot('cloud-urdu-classic.png')

  await page.setViewportSize({ width: 1024, height: 720 })
  await go('mode=customer&lang=pt-BR&theme=light')
  const customer = page.getByRole('region', { name: 'Cloud' })

  await page.getByRole('button', { name: 'Comprar', exact: true }).waitFor()
  assert.ok((await customer.innerText()).includes('Empresas'))
  await shot('cloud-customer-ptbr-light.png')
  const buyCustomer = page.getByRole('button', { name: 'Comprar', exact: true })

  await buyCustomer.focus()
  assert.equal(await buyCustomer.evaluate((element) => element === document.activeElement), true)
  await page.keyboard.press('Enter')
  await page.locator('#cloud-customer-status-title').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Comprar', exact: true }).count(), 0)
  await go('mode=customer&lang=pt-BR&theme=dark')
  await page.getByRole('button', { name: 'Comprar', exact: true }).waitFor()
  await shot('cloud-customer-ptbr-dark.png')
  await page.setViewportSize({ width: 360, height: 740 })
  await go('mode=customer&lang=ur&theme=light&style=classic')
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl')
  assert.equal(await page.locator('html').getAttribute('data-mexerica-style'), 'classic')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)

  assert.deepEqual(pageErrors, [])
  assert.deepEqual(external, [])
  assert.equal(context.pages().length, 1)
  console.log(
    'Cloud fixtures passed: eligibility, reconfirmation, lost stock, statuses, themes, keyboard and RTL; no external requests.',
  )
} finally {
  await browser.close()
}
