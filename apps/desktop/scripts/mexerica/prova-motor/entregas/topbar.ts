// Whether anything in the top bar sits over the logo, in real windows of several widths.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { startStack } from '../stack.ts'
import { signIn } from '../desktop-sign-in.ts'
import { stopAll } from '../processes.ts'
import { newTask } from '../ui.ts'

import { startApp } from './app.ts'

const out = process.env.SAIDA!

mkdirSync(out, { recursive: true })
const stack = await startStack({ boxes: true })
const app = await startApp(process.env.APP_BIN!, stack.apiUrl)
const page = app.page

page.setDefaultTimeout(30_000)
await signIn(page, stack)
const results: Record<string, unknown>[] = []
const desktop = (file: string) => {
  if (process.platform !== 'win32') return
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${file}')`])
}
const measure = () =>
  page.evaluate(() => {
    const bar = document.querySelector('[data-mexerica-top-bar]')!
    const logo = bar.querySelector('img')!.getBoundingClientRect()
    const over = [...bar.querySelectorAll('button')]
      .map((button) => ({ name: button.getAttribute('aria-label') ?? button.textContent, box: button.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.left < logo.right && box.right > logo.left)
      .map(({ name }) => name)
    const actions = bar.querySelector('[data-berga-actions]')?.getBoundingClientRect()
    const probe = document.body.appendChild(document.createElement('div'))

    probe.style.width = 'var(--caption-reserve)'
    const reserve = probe.getBoundingClientRect().width

    probe.remove()

    return {
      inner: innerWidth,
      outer: outerWidth,
      screen: screen.width,
      reserve: Math.round(reserve),
      logo: [Math.round(logo.left), Math.round(logo.right)],
      actions: actions ? [Math.round(actions.left), Math.round(actions.right)] : null,
      over,
    }
  })
const open = async (locale: string) => {
  await page.evaluate((next) => localStorage.setItem('nuphos.locale', next), locale)
  await page.reload()
  await page.locator('[data-mexerica-top-bar] img').first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(3_000)
}

// A conversation on screen, where the bar carries both Berga and the control tower.
await open('en')
await newTask(page)
await page.waitForTimeout(2_000)
for (const width of [1024, 1280, 1440, 1920]) {
  for (const locale of ['pt-BR', 'en', 'de']) {
    await open(locale)
    // macOS reserves no room for window buttons, so a sized viewport is the real layout there,
    // and its hosted screen is narrower than these widths.
    if (process.platform === 'darwin') await page.setViewportSize({ width, height: 700 })
    else
      await page.evaluate((next) => {
        moveTo(0, 0)
        resizeTo(next, Math.min(900, screen.availHeight))
      }, width)
    await page.waitForTimeout(2_000)
    for (const panel of ['closed', 'open']) {
      const toggle = page.locator('.workspace-dock-toggle button, button.workspace-dock-toggle').first()

      if (panel === 'open' && (await toggle.count())) await toggle.click()
      await page.waitForTimeout(1_500)
      const found = await measure()
      const row = { width, locale, panel, toggled: await toggle.count(), ...found }
      const name = `topbar-${String(width)}-${locale}-${panel}`

      results.push(row)
      console.log(JSON.stringify(row))
      await page.screenshot({ path: join(out, `${name}.png`), clip: { x: 0, y: 0, width: found.inner, height: 70 } }).catch(() => {})
      if (locale === 'de') desktop(join(out, `${name}-screen.png`))
      if (panel === 'open' && (await toggle.count())) await toggle.click()
    }
  }
}
writeFileSync(join(out, 'topbar.json'), JSON.stringify(results, null, 2))
await app.browser.close().catch(() => {})
await stopAll()
const bad = results.filter((row) => (row.over as string[]).length > 0 || Math.abs((row.inner as number) - (row.width as number)) > 20)

console.log(`${String(results.length - bad.length)}/${String(results.length)} without overlap at the asked width`)
process.exit(bad.length ? 1 : 0)
