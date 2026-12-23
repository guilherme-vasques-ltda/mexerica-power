// The "I don't understand" button keeps its place while it is away: a second click on the same point
// chooses nothing, on every card and in both styles.
// Start: pnpm exec vite --config vite.question-explain-preview.config.mjs
// Run: CHROMIUM_EXECUTABLE=/path/to/chrome node scripts/test-explain-place.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const EXPLAIN = ':is([data-approval-explain], [data-question-explain])'
const APPROVALS = ['approval-panel', 'approval-chat', 'approval-inbox']
const cases = [
  ...['chat', 'inbox'].map((surface) => ({ surface, name: 'first' })),
  ...APPROVALS.flatMap((surface) => [
    { surface, name: 'first', query: 'wait=4000' },
    { surface, name: 'quick', query: 'wait=60' },
    { surface, name: 'no AI', query: 'wait=60&ai=none' },
    { surface, name: 'again', query: 'wait=60', again: true },
  ]),
]
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE,
})

try {
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 } })
  const button = page.locator(`${EXPLAIN} button`)
  let clicks = 0

  for (const style of ['', 'classic'])
    for (const { surface, name, query = '', again } of cases) {
      const label = `${surface}, ${name}, ${style || 'current'} style`
      const open = async () => {
        await page.goto(`http://127.0.0.1:52461/?surface=${surface}&style=${style}&${query}`)
        await button.waitFor({ timeout: 90_000 })
        await page.evaluate(() => document.fonts.ready)
        if (!again) return
        await button.click()
        await page.locator(`${EXPLAIN} p`).first().waitFor()
        await button.waitFor()
      }

      await open()
      const box = await button.boundingBox()

      assert.ok(box)
      for (let y = 2; y < box.height; y += 4)
        for (const x of [0.3, 0.7]) {
          await open()
          const point = [box.x + box.width * x, box.y + y]

          await page.mouse.click(...point)
          await page.waitForTimeout(180)
          await page.mouse.click(...point)
          await page.waitForTimeout(40)
          assert.deepEqual(
            await page.evaluate(() => window.decided),
            [],
            `${label}, y ${String(y)}`,
          )
          clicks++
        }
      console.log(`ok ${label} (button ${String(box.height)} px)`)
    }
  console.log(`PASS: ${String(clicks)} double clicks, no choice made`)
} finally {
  await browser.close()
}
