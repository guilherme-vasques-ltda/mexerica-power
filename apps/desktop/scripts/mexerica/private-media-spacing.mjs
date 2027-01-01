// With broadcast mode off, the space between each picture and what sits above it must be the one
// the stack asks for. Run from apps/desktop: node scripts/mexerica/private-media-spacing.mjs
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const desktop = fileURLToPath(new URL('../..', import.meta.url))

// `box` is the picture's own box, `stack` the one whose class gives `space` between its children.
const CASES = [
  { name: 'progress', box: 'div.h-64', stack: '.space-y-3', space: 12 },
  { name: 'review', box: 'form img', stack: 'form', space: 8 },
  // The fields of the selected region, under the picture they belong to.
  { name: 'crop', box: 'form .grid-cols-2', stack: '.space-y-2:not(form)', space: 8 },
  { name: 'conclusion', box: 'img[alt="Preview"]', stack: '.space-y-3', space: 12 },
]

/** From the box up to the stack's child, then down to the bottom of the child before it. */
function gap(box, stack) {
  let child = box

  // Without the wrapper the box has no such ancestor: its own neighbour is what it sits under.
  while (box.closest(stack) && !child.parentElement.matches(stack)) child = child.parentElement
  const above = child.previousElementSibling.getBoundingClientRect().bottom

  return Math.round((box.getBoundingClientRect().top - above) * 10) / 10
}

const server = await createServer({
  configFile: false,
  root: `${desktop}/test-fixtures/private-media`,
  plugins: [react()],
  css: { postcss: desktop },
  publicDir: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, fs: { allow: [`${desktop}/../..`] } },
})

process.chdir(desktop)
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
let failed = false

try {
  for (const { name, box, stack, space } of CASES) {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } })

    await page.goto(`${url}spacing.html?case=${name}`)
    await page.locator(box).waitFor({ state: 'attached', timeout: 180_000 })
    await page.waitForTimeout(500)
    const measured = await page.locator(box).evaluate(gap, stack)

    failed ||= measured !== space
    console.log(
      `${measured === space ? 'ok  ' : 'FAIL'} ${name}: ${measured}px, expected ${space}px`,
    )
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
process.exitCode = failed ? 1 : 0
