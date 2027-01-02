import assert from 'node:assert/strict'
import { mkdirSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { createServer } from 'vite'

const root = path.dirname(fileURLToPath(import.meta.url))
const dependencyRoot = process.env.PROOF_DEPENDENCIES
const require = createRequire(path.join(dependencyRoot, 'package.json'))
const { chromium } = require('playwright')
const output = process.argv[2]
const rounds = Number(process.argv[3] ?? '20')
const server = await createServer({
  root,
  configFile: false,
  plugins: [react()],
  optimizeDeps: { entries: ['browser-card-proof.html'] },
  server: {
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [path.resolve(root, '../..'), realpathSync(path.join(root, 'node_modules'))] },
  },
})
mkdirSync(output, { recursive: true })
await server.listen()
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
)
const presets = [
  { language: 'pt-BR', theme: 'light', width: 1080, name: 'claro' },
  { language: 'pt-BR', theme: 'dark', width: 1080, name: 'escuro' },
  { language: 'ur', theme: 'light', width: 380, name: 'urdu' },
]
try {
  for (let round = 0; round < rounds; round++) {
    const { language, theme, width, name } = presets[round % presets.length]
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      reducedMotion: 'reduce',
    })

    try {
      await page.goto(`${base}browser-card-proof.html?language=${language}&theme=${theme}`)
      const personal = page.locator('[data-session=local]')
      const managed = page.locator('[data-session=managed]')
      const own = personal.locator('[data-message=current]')
      const remote = managed.locator('[data-message=current]')
      const waitText = (selector, text) =>
        page.waitForFunction(
          ([css, value]) => document.querySelector(css)?.textContent.includes(value),
          [selector, text],
          { timeout: 10_000 },
        )
      await own.locator('bdi').waitFor({ timeout: 30_000 })
      assert.equal(await own.locator('bdi').innerText(), 'sample-a.example')
      assert.equal(await remote.locator('bdi').innerText(), 'sample-b.example')
      assert.equal(await own.locator('li').count(), 7)
      assert.equal(await remote.locator('li').count(), 7)
      assert.equal(await remote.getByRole('button').count(), 0)
      assert.equal(await managed.locator('[data-message=before] bdi').count(), 0)
      assert.equal(await personal.locator('[data-message=before] bdi').count(), 0)
      assert.equal((await own.innerText()).includes('hidden='), false)
      assert.equal((await own.innerText()).includes('Synthetic title not for chat'), false)
      assert.equal(
        await page.locator('html').getAttribute('dir'),
        language === 'ur' ? 'rtl' : 'ltr',
      )
      assert.equal(
        await page.locator('html').evaluate((html) => html.classList.contains('light')),
        theme === 'light',
      )
      await own.locator('img').waitFor({ timeout: 10_000 })
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
        false,
      )
      if (round < presets.length)
        await page.screenshot({
          fullPage: true,
          path: path.join(output, `${process.platform}-${name}.png`),
        })
      if (language === 'pt-BR') {
        await own.getByRole('button', { name: 'Assumir o controle' }).press('Enter')
        await own.getByRole('button', { name: 'Devolver ao Agente' }).press('Enter')
        await own.getByRole('button', { name: 'Expandir', exact: true }).click()
        assert.deepEqual(
          await page.evaluate(() =>
            window.proofRequests
              .filter(({ action }) => ['pause', 'resume', 'open'].includes(action))
              .map(({ action, session, id }) => [action, session, id]),
          ),
          [
            ['pause', 'local', 5],
            ['resume', 'local', 5],
            ['open', 'local', 5],
          ],
        )
      }
      await managed.locator('[data-end]').click()
      const summary = remote.getByRole('button')
      await summary.press('Enter')
      await waitText('[data-session=managed] [data-message=current]', 'sample-b.example')
      assert.equal(await summary.getAttribute('aria-expanded'), 'true')
      assert.equal(
        await page.evaluate(() => window.proofRequests.every(({ session }) => session === 'local')),
        true,
      )
      console.log(`PASS ${round + 1}/${rounds}: ${process.platform}, ${name}`)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
