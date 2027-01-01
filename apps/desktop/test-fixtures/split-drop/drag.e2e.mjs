// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Real-mouse check of the split drop preview. Run the fixture first:
//   npx vite --config test-fixtures/split-drop/vite.config.mjs
// then: node test-fixtures/split-drop/drag.e2e.mjs [outDir]
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'

import { chromium } from 'playwright-core'

const out = process.argv[2]
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
const page = await browser.newPage({ viewport: { width: 1100, height: 520 } })
const errors = []

page.on('pageerror', (error) => errors.push(error.message))
if (out) mkdirSync(out, { recursive: true })
const shot = (name) => (out ? page.screenshot({ path: `${out}/${name}.png` }) : undefined)
const open = async (query) => {
  await page.goto(`http://127.0.0.1:52504/?${query}`)
  await page.waitForSelector('[data-title]')
}
const titles = () =>
  page.$$eval('[data-workspace-split-pane]', (nodes) =>
    nodes
      .map((n) => [n.getBoundingClientRect().left, n.querySelector('[data-title]').textContent])
      .sort((a, b) => a[0] - b[0])
      .map(([, title]) => title),
  )
const hint = () => page.locator('[role="status"]').textContent()
const overlays = () => page.locator('[role="status"]').count()
const row = async (id) => {
  const box = await page.locator(`[data-row="${id}"]`).boundingBox()

  return [box.x + 30, box.y + box.height / 2]
}
// Fractions of the split area, which starts after the 200px sidebar.
const at = (x, y = 0.5) => [200 + 900 * x, 520 * y]
async function lift([x, y]) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 10, y + 10, { steps: 3 })
}
async function hover([x, y]) {
  await page.mouse.move(x, y, { steps: 8 })
  await page.mouse.move(x + 1, y)
  await page.waitForTimeout(400)
}
async function release() {
  await page.mouse.up()
  await page.waitForTimeout(400)
}

for (const theme of ['dark', 'light']) {
  await open(`lang=pt-BR&theme=${theme}`)
  // A new conversation on an edge splits.
  await lift(await row('costs'))
  await hover(at(0.95))
  assert.equal(await hint(), 'Dividir à direita')
  await release()
  assert.deepEqual(await titles(), ['Proposta', 'Custos'])

  // Its own pane: nothing, centre or edge.
  await lift(await row('proposal'))
  for (const point of [at(0.25), at(0.02)]) {
    await hover(point)
    assert.equal(await hint(), '')
  }
  await release()
  assert.deepEqual(await titles(), ['Proposta', 'Custos'])

  // The centre of another pane: both names, then the swap.
  await lift(await row('proposal'))
  await hover(at(0.75))
  assert.equal(await hint(), '“\u2068Proposta\u2069” e “\u2068Custos\u2069” vão trocar de lugar.')
  await shot(`troca-${theme}`)
  await release()
  assert.deepEqual(await titles(), ['Custos', 'Proposta'])
  assert.equal(await overlays(), 0)

  // The pane grip says the same.
  const grip = await page.locator('[title="Arraste para mover este painel"]').first().boundingBox()

  await lift([grip.x + grip.width / 2, grip.y + grip.height / 2])
  await hover(at(0.75))
  assert.match(await hint(), /vão trocar de lugar/)
  await shot(`alca-${theme}`)
  await release()

  // Not open yet keeps "Open here", and Escape cancels without a trace.
  const before = await titles()

  await lift(await row('long'))
  await hover(at(0.75))
  assert.equal(await hint(), 'Abrir aqui')
  await shot(`abrir-aqui-${theme}`)
  // The pane takes that chat mid-drag (as a session change would): the hint follows.
  await page.evaluate(() => {
    const [first] = [...window.panes.values()]

    first.actions.selectSession('long')
  })
  await hover(at(0.75, 0.52))
  assert.match(await hint(), /Planejamento trimestral.*…/)
  await shot(`nomes-longos-${theme}`)
  await page.setViewportSize({ width: 620, height: 520 })
  await hover([200 + 420 * 0.75, 260])
  await shot(`painel-estreito-${theme}`)
  await page.setViewportSize({ width: 1100, height: 520 })
  await page.keyboard.press('Escape')
  await release()
  assert.equal(await overlays(), 0)
  assert.equal((await titles()).length, before.length)

  await open(`lang=pt-BR&theme=${theme}&broadcast`)
  await lift(await row('costs'))
  await hover(at(0.95))
  await release()
  await lift(await row('proposal'))
  await hover(at(0.75))
  assert.equal(await hint(), 'Estes dois painéis vão trocar de lugar.')
  assert.doesNotMatch(await page.locator('[role="status"]').innerHTML(), /Proposta|Custos/)
  await shot(`apresentacao-${theme}`)
  await release()
  assert.deepEqual(await titles(), ['Custos', 'Proposta'])
}

assert.deepEqual(errors, [])
console.log('ok: split, own pane, swap, grip, open here, mid-drag change, cancel, presentation')
await browser.close()
