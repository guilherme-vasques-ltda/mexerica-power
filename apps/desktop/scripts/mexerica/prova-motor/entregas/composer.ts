// Nothing in the message box sits over anything else, and the browser toolbar fits its panel.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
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
await signIn(page, stack).catch(async () => {
  await page.screenshot({ path: join(out, 'signin.png') })
  console.log(
    await page
      .getByRole('checkbox')
      .evaluateAll((all) =>
        all.map((c) => `${c.getAttribute('aria-checked')} ${c.getAttribute('aria-label')}`),
      ),
  )
  process.exit(3)
})
const site = createServer((_, response) => {
  response.setHeader('content-type', 'text/html; charset=utf-8')
  response.end(
    '<!doctype html><title>Invented shop</title><body style="font:24px sans-serif;background:#fff;color:#111"><h1>Invented product page</h1><p>Fictional content.</p></body>',
  )
})

await new Promise<void>((done) => site.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${String((site.address() as { port: number }).port)}/`

const size = async (width: number) => {
  // The hosted Mac screen is 1024 px wide; macOS reserves no room for window buttons.
  if (process.platform === 'darwin') await page.setViewportSize({ width, height: 700 })
  else
    await page.evaluate((next) => {
      moveTo(0, 0)
      resizeTo(next, 700)
    }, width)
  await page.waitForTimeout(2_000)
}
const panel = async (open: boolean) => {
  const toggle = page.locator('button.workspace-dock-toggle:visible').first()

  if (((await toggle.getAttribute('aria-pressed')) === 'true') !== open) await toggle.click()
  await page.waitForTimeout(1_500)
  if (((await toggle.getAttribute('aria-pressed')) === 'true') !== open)
    throw new Error('the side panel did not follow')
}

const measure = () =>
  page.evaluate(() => {
    const box = [...document.querySelectorAll('.composer-two-lines')]
      .map((card) => card.closest('.composer-surface')!)
      .find((card) => card.getBoundingClientRect().width > 0)!
    const clipped = (element: Element, rect: DOMRect) => {
      let { left, right, top, bottom } = rect

      for (
        let at: Element | null = element;
        at && at !== box.parentElement;
        at = at.parentElement
      ) {
        const style = getComputedStyle(at)

        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
        const own = at.getBoundingClientRect()

        left = Math.max(left, own.left)
        right = Math.min(right, own.right)
        top = Math.max(top, own.top)
        bottom = Math.min(bottom, own.bottom)
      }

      return { left, right, top, bottom }
    }
    const seen = (element: Element) =>
      !element.closest('[inert], .sr-only, [aria-hidden="true"], [hidden], .atlas-composer') &&
      getComputedStyle(element).visibility !== 'hidden' &&
      getComputedStyle(element).opacity !== '0'
    const atoms: { name: string; element: Element; rect: ReturnType<typeof clipped> }[] = []
    const add = (name: string, element: Element, raw: DOMRect) => {
      const rect = clipped(element, raw)

      if (seen(element) && rect.right - rect.left > 1 && rect.bottom - rect.top > 1)
        atoms.push({ name, element, rect })
    }

    for (const element of box.querySelectorAll('button, [role="checkbox"]'))
      add(
        element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
        element,
        element.getBoundingClientRect(),
      )
    const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)

    while (texts.nextNode()) {
      const node = texts.currentNode

      if (!node.textContent?.trim()) continue
      const range = document.createRange()

      range.selectNodeContents(node)
      for (const rect of range.getClientRects())
        add(`"${node.textContent.trim()}"`, node.parentElement!, rect)
    }
    const over: string[] = []
    const edge = box.getBoundingClientRect()

    atoms.forEach((a, index) => {
      if (a.rect.left < edge.left - 1 || a.rect.right > edge.right + 1)
        over.push(`${a.name} outside the box`)
      for (const b of atoms.slice(index + 1)) {
        if (a.element.contains(b.element) || b.element.contains(a.element)) continue
        const x = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left)
        const y = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top)

        if (x > 1 && y > 1)
          over.push(`${a.name} over ${b.name} by ${String(Math.round(x))}x${String(Math.round(y))}`)
      }
    })
    // The checkbox must take the click itself.
    const check = box.querySelector('[role="checkbox"]')
    const at = check?.getBoundingClientRect()
    const hit = at && document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)
    const checkReachable =
      check && atoms.some((a) => a.element === check) ? check === hit || check.contains(hit!) : null

    const view = document.querySelector('webview')
    const form = view?.closest('.flex.h-full.min-h-0.w-full.flex-col')?.querySelector('form')
    let toolbar = null

    if (form && form.getBoundingClientRect().width > 0) {
      const bar = form.getBoundingClientRect()
      const scrolls: string[] = []
      let pane: Element | null = view!

      while ((pane = pane.parentElement))
        if (
          pane.clientWidth > 0 &&
          getComputedStyle(pane).overflowX !== 'visible' &&
          (pane.scrollWidth > pane.clientWidth + 1 || pane.scrollLeft > 0)
        )
          scrolls.push(`${String(pane.clientWidth)}/${String(pane.scrollWidth)}`)
      toolbar = {
        width: Math.round(bar.width),
        address: Math.round(form.querySelector('input')!.getBoundingClientRect().width),
        outside: [...form.querySelectorAll('button, input')]
          .filter((e) => {
            const r = e.getBoundingClientRect()

            return r.width > 0 && (r.left < bar.left - 1 || r.right > bar.right + 1)
          })
          .map((e) => e.getAttribute('aria-label')),
        scrolls,
      }
    }

    return {
      inner: innerWidth,
      box: Math.round(edge.width),
      plan: atoms.some((a) => a.element.getAttribute('role') === 'checkbox'),
      checkReachable,
      over,
      toolbar,
    }
  })

const results: Record<string, unknown>[] = []
const open = async (locale: string) => {
  await page.evaluate((next) => localStorage.setItem('nuphos.locale', next), locale)
  await page.reload()
  await page.locator('[data-mexerica-top-bar] img').first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(3_000)
}
const check = async (screen: string) => {
  for (const locale of ['pt-BR', 'de']) {
    for (const width of [900, 1024, 1440]) {
      for (const side of [false, true]) {
        await size(width)
        await panel(side)
        const found = await measure()
        const row = { screen, locale, width, panel: side ? 'open' : 'closed', ...found }

        results.push(row)
        console.log(JSON.stringify(row))
        await page
          .screenshot({ path: join(out, `${screen}-${String(width)}-${locale}-${row.panel}.png`) })
          .catch(() => {})
      }
    }
    if (locale === 'pt-BR') await again('de', screen)
  }
}
const again = async (locale: string, _screen: string) => {
  await open(locale)
  await page.waitForTimeout(2_000)
}

await open('en')
await newTask(page)
await size(1440)
await panel(true)
await page.getByRole('button', { name: 'Browser', exact: true }).click()
const address = page.getByPlaceholder('Search or enter URL').last()

await address.waitFor()
await page.waitForTimeout(4_000)
await address.fill(url)
await address.press('Enter')
await page.getByText('Invented shop', { exact: true }).first().waitFor()
await again('pt-BR', 'new')
await check('new')

// The same box inside a conversation.
await open('en')
await newTask(page)
await size(1440)
await page.locator('.atlas-composer').last().click()
await page.keyboard.type('Look at the invented shop')
await page.keyboard.press('Enter')
await page.waitForTimeout(10_000)
await again('pt-BR', 'conversation')
await check('conversation')

writeFileSync(join(out, 'composer.json'), JSON.stringify(results, null, 2))
await app.browser.close().catch(() => {})
await stopAll()
const bad = results.filter((row) => {
  const bar = row.toolbar as { outside: unknown[]; scrolls: unknown[] } | null

  return (
    (row.over as string[]).length > 0 ||
    row.checkReachable === false ||
    Math.abs((row.inner as number) - (row.width as number)) > 20 ||
    (bar !== null && (bar.outside.length > 0 || bar.scrolls.length > 0))
  )
})

console.log(`${String(results.length - bad.length)}/${String(results.length)} clean`)
process.exit(bad.length ? 1 : 0)
