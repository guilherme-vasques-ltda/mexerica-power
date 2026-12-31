// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Real-mouse check of an interrupted tab drag. Start the fixture first:
//   pnpm exec vite --config vite.tab-drag-preview.config.mjs --port 52505 --strictPort
// then: node test-fixtures/tab-drag/drag.e2e.mjs [outDir]
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

import { chromium } from 'playwright-core'

const out = process.argv[2] ?? '/tmp/tab-drag'
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
const page = await browser.newPage({ viewport: { width: 840, height: 160 } })

mkdirSync(out, { recursive: true })

const order = () => page.getAttribute('[data-order]', 'data-order')
const saves = () => page.getAttribute('[data-saves]', 'data-saves')
const center = async (title) => {
  const box = await page.getByRole('button', { name: title, exact: true }).boundingBox()

  assert.ok(box, title)

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function dragAcross(theme, shot) {
  await page.goto(`http://127.0.0.1:52505/?theme=${theme}`)
  await page.getByRole('button', { name: 'Laranja', exact: true }).waitFor()
  assert.equal(await order(), 'Laranja|Folha|Gomo')
  const from = await center('Laranja')
  const to = await center('Gomo')

  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.screenshot({ path: `${out}/${shot}-arraste.png` })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.equal(await order(), 'Laranja|Folha|Gomo', `${theme} escape keeps the order`)
  assert.equal(await saves(), '0', `${theme} escape does not save`)
  await page.waitForFunction(
    () => !document.querySelector('[data-dragging], [data-preview-shift], [data-drop-settling]'),
  )
  await page.waitForTimeout(220)
  await page.screenshot({ path: `${out}/${shot}-cancelado.png` })

  const again = await center('Laranja')
  const leaf = await center('Folha')

  await page.mouse.move(again.x, again.y)
  await page.mouse.down()
  await page.mouse.move(again.x + 16, again.y, { steps: 4 })
  await page.mouse.move(leaf.x, leaf.y, { steps: 10 })
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  assert.equal(await saves(), '0', `${theme} blur does not save`)
  assert.equal(await order(), 'Laranja|Folha|Gomo')

  const third = await center('Laranja')
  const drop = await center('Gomo')

  await page.mouse.move(third.x, third.y)
  await page.mouse.down()
  await page.mouse.move(third.x + 16, third.y, { steps: 4 })
  await page.mouse.move(drop.x, drop.y, { steps: 10 })
  await page.mouse.up()
  assert.equal(await saves(), '1', `${theme} one valid save`)
  assert.equal(await order(), 'Folha|Gomo|Laranja')
  await page.screenshot({ path: `${out}/${shot}-solto.png` })
}

await dragAcross('light', 'clara')
await dragAcross('dark', 'escura')
await browser.close()
console.log('tab drag mouse proof ok')
