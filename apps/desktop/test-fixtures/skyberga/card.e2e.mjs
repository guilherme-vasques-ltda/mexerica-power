// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Real-mouse check of the request card and of Pause and Continue. Run the fixture first:
//   npx vite --config vite.skyberga-preview.config.mjs
// then: CHROME=/path/to/chrome node test-fixtures/skyberga/card.e2e.mjs [outDir]
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'

import { chromium } from 'playwright-core'

const url = process.env.URL ?? 'http://127.0.0.1:52393'
const out = process.argv[2]
const source = readFileSync(new URL('../../src/i18n/languages.ts', import.meta.url), 'utf8')
const languages = [...new Set([...source.matchAll(/code: '([\w-]+)'/g)].map(([, code]) => code))]
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/local/bin/chromium',
  args: ['--no-sandbox'],
})
const page = await browser.newPage({ viewport: { width: 520, height: 520 } })
// The first page waits for Vite to build the styles.
page.setDefaultTimeout(60_000)
page.on('pageerror', (error) => console.error(error.message))
const card = page.locator('[role="group"][data-focused]')
const approve = card.locator('button').nth(0)
const decline = card.locator('button').nth(1)
const asked = () => page.evaluate(() => window.asked)
const boxes = async () => [
  await card.boundingBox(),
  await approve.boundingBox(),
  await decline.boundingBox(),
]
const shot = (name) => (out ? page.screenshot({ path: `${out}/${name}.png` }) : undefined)

async function open(lang, state = 'asking') {
  await page.mouse.move(0, 500)
  await page.goto(`${url}/card.html?lang=${lang}&state=${state}`)
  await page.waitForSelector(state === 'asking' ? '[data-focused]' : '[data-bar-action]')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(700)
}

if (out) mkdirSync(out, { recursive: true })
assert.equal(languages.length, 21, 'every language of the app')
try {
  for (const lang of languages) {
    await open(lang)
    const before = await boxes()

    await shot(`${lang}-sem-foco`)
    await page.mouse.move(before[2].x + 6, before[2].y + before[2].height / 2)
    await page.waitForTimeout(250)
    assert.deepEqual(await boxes(), before, `${lang}: nothing moves under the pointer`)
    await card.evaluate((node) => node.focus())
    await page.waitForTimeout(250)
    assert.equal(await card.getAttribute('data-focused'), 'true')
    assert.deepEqual(await boxes(), before, `${lang}: nothing moves with the focus`)
    await shot(`${lang}-com-foco`)
  }
  for (const lang of ['pt-BR', 'en', 'de'])
    for (const part of [0.1, 0.3, 0.5, 0.7, 0.95]) {
      await open(lang)
      const { x, y, width, height } = await decline.boundingBox()

      assert.equal(await card.getAttribute('data-focused'), 'false')
      await page.mouse.click(x + width * part, y + height / 2, { delay: 80 })
      assert.deepEqual(await asked(), ['deny'], `${lang}: the first click at ${part} declines`)
      await page.waitForTimeout(800)
      await page.mouse.click(x + width * part, y + height / 2, { delay: 80 })
      assert.ok(!(await asked()).includes('approve'), `${lang}: the second never approves`)
    }

  const action = page.locator('[data-bar-action]')
  // `place` is the click's place in a row of clicks, as the system counts it.
  const click = async (place = 1) => {
    const { x, y, width, height } = await action.boundingBox()

    await page.mouse.move(x + width / 2, y + height / 2)
    await page.mouse.down({ clickCount: place })
    await page.mouse.up({ clickCount: place })
  }

  await open('pt-BR', 'paused')
  await action.dblclick({ delay: 20 })
  assert.deepEqual(await asked(), ['resume'], 'a double click on Continue only continues')
  await page.waitForTimeout(700)
  for (let place = 1; place <= 6; place++) {
    await click(place)
    await page.waitForTimeout(300)
  }
  assert.deepEqual(
    await asked(),
    ['resume', 'pause'],
    'clicks in a row that began on Pause never continue',
  )
  await page.waitForTimeout(700)
  await click()
  assert.deepEqual(await asked(), ['resume', 'pause', 'resume'], 'a new click continues')
} finally {
  await browser.close()
}
console.log(`ok: ${languages.length} languages`)
