// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Real-mouse check of pinned Bots and Sessions. Run the fixture first:
//   npx vite --config test-fixtures/bot-pins/vite.config.mjs
// then: node test-fixtures/bot-pins/drag.e2e.mjs [outDir]
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

import { chromium } from 'playwright-core'

const url = 'http://127.0.0.1:52398/'
const out = process.argv[2]
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/local/bin/chromium',
  args: ['--no-sandbox'],
})
const page = await browser.newPage({ viewport: { width: 300, height: 760 } })
if (out) mkdirSync(out, { recursive: true })
const shot = (name) => (out ? page.screenshot({ path: `${out}/${name}.png` }) : undefined)
const pins = () => page.$$eval('[data-bot-pin-key]', (nodes) => nodes.map((n) => n.title))
const group = (title) =>
  page.$$eval(
    '[data-session-drop]',
    (nodes, wanted) => {
      const node = nodes.find((n) =>
        n.querySelector('button')?.getAttribute('aria-label')?.startsWith(wanted),
      )

      return node ? [...node.querySelectorAll('[data-row]')].map((r) => r.textContent) : null
    },
    title,
  )
const center = async (locator) => {
  const box = await locator.boundingBox()

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
async function drag(from, to) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(400)
}
const pin = (name) => page.locator(`[data-bot-pin-key][title="${name}"]`)

await page.goto(url)
await page.evaluate(() => localStorage.clear())
await page.reload()
await page.waitForSelector('[data-bot-pin-key]')
assert.deepEqual(await pins(), ['Mike', 'Titatinos'])
assert.deepEqual(await group('X'), [])
await shot('1-inicio')

const reload = async () => {
  await page.reload()
  await page.waitForSelector('[data-session-drop]')
}
const loose = () => group('No session')

// 1. Pins reorder by dragging, and the order survives a reload.
const shelf = await center(pin('Titatinos'))
await drag(await center(pin('Mike')), { x: shelf.x + 20, y: shelf.y })
assert.deepEqual(await pins(), ['Titatinos', 'Mike'])
await reload()
assert.deepEqual(await pins(), ['Titatinos', 'Mike'])
await shot('2-fixados-reordenados')

// 2. A pinned Bot dropped on an empty Session lands there, and stays after a reload.
const emptyX = page.locator('[data-session-drop]', { hasText: 'Drag Bots here' })
await drag(await center(pin('Mike')), await center(emptyX))
assert.deepEqual(await pins(), ['Titatinos'])
assert.deepEqual(await group('X'), ['Mike'])
await shot('3-solto-na-sessao-vazia')
await reload()
assert.deepEqual(await pins(), ['Titatinos'])
assert.deepEqual(await group('X'), ['Mike'])
await shot('4-depois-de-recarregar')

// 3. A pinned Bot dropped on a Session that has Bots joins them.
await drag(
  await center(pin('Titatinos')),
  await center(page.locator('[data-session-drop]').nth(1).locator('button').first()),
)
assert.deepEqual(await pins(), [])
assert.deepEqual(await group('Y'), ['Luna', 'Titatinos'])
await reload()
assert.deepEqual(await group('Y'), ['Luna', 'Titatinos'])
await shot('5-segundo-fixado-na-sessao-y')

// 4. Back to "No session" from the Session, and the Bot appears there after a reload.
const row = page.locator('[data-row="agent-session:b0"]')
await drag(
  await center(row),
  await center(page.locator('[data-session-drop]').last().locator('button').first()),
)
assert.deepEqual(await group('X'), [])
assert.ok((await loose()).includes('Mike'))
await reload()
assert.ok((await loose()).includes('Mike'))
await shot('6-volta-a-sem-sessao')
console.log(
  'ok: reorder, drop on empty Session, drop on Session with Bots, back to No session, after reload',
)
await browser.close()
