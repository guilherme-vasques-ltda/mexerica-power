import { constants, copyFile } from 'node:fs/promises'
import { redactAxLabel } from '../../../apps/desktop/electron/main/mexerica/skyberga/decision-redaction.ts'
import { windowView } from '../../../apps/desktop/electron/main/mexerica/skyberga/window-view.ts'

export function observed(state) {
  if (!state) return { status: 'unavailable' }
  const view = windowView(state)

  return { ...view, more: view.more || !!state.cut }
}

export function question(step, seen) {
  if (step.ends !== 'delete' || !seen || seen.length > 120 || seen !== redactAxLabel(seen)) {
    return null
  }

  return seen
}

const one = async (locator) => (await locator.count()) === 1 && (await locator.isVisible())
const exact = (name) => ({ name, exact: true })

export async function scopedPress(page, step, { heading, detail, action }, ask) {
  if (!heading || !detail || !action) return 'ambiguous'
  const context = new RegExp(`^${RegExp.escape(detail)}(?=\\s|$)`, 'u')
  const group = page
    .locator('form, tr, article, [role="row"]')
    .filter({ has: page.getByRole('heading', exact(heading)) })
    .filter({ has: page.getByText(context) })
  const button = group.getByRole('button', exact(action))

  if (!(await one(group)) || !(await one(button))) return 'ambiguous'
  if (await group.locator('textarea, [contenteditable], input:not([type=hidden])').count())
    return 'unsupported'
  const control = await button.elementHandle()
  const changes = await control.evaluateHandle((node) => {
    const state = { changed: false }
    const observer = new globalThis.MutationObserver(() => {
      state.changed = true
    })

    observer.observe(node.ownerDocument, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    })

    return { state, observer }
  })

  try {
    const label = await group.innerText()
    const text = question(step, label.replace(/\s+/gu, ' ').trim())

    if (!text || !(await ask(text))) return 'cancelled'
    if (!(await one(button)) || label !== (await group.innerText())) return 'stale'
    if (await changes.evaluate(({ state }) => state.changed)) return 'stale'
    await control.click({ timeout: 1200 })

    return 'dispatched'
  } finally {
    await changes.evaluate(({ observer }) => observer.disconnect()).catch(() => {})
    await changes.dispose()
    await control.dispose()
  }
}

export async function choose(page, name) {
  const option = page.getByRole('radio', exact(name))

  if (!(await one(option))) return false
  await option.check({ timeout: 1200 })

  return option.isChecked()
}

export async function submitChoice(page, { name, action, confirmation }, ask) {
  const selected = page.getByRole('radio', exact(name))
  const button = page.getByRole('button', exact(action))
  const receipt = page.getByText(confirmation, { exact: true })
  const ready = async () =>
    (await one(button)) &&
    (await one(selected)) &&
    (await selected.isChecked()) &&
    !(await receipt.count())

  if (!(await ready())) return 'blocked'
  const control = await button.elementHandle()

  try {
    if (!(await ask(await control.innerText(), name))) return 'cancelled'
    if (!(await ready())) return 'stale'
    await control.click({ timeout: 1200 })

    return (await one(receipt)) ? 'verified' : 'uncertain'
  } finally {
    await control.dispose()
  }
}

export async function section(page, name) {
  const heading = page.getByRole('heading', exact(name))

  if (!(await one(heading))) return []
  const text = await heading.evaluate((start) => {
    const lines = []
    let node = start.nextElementSibling

    while (node && lines.length < 12) {
      if (!node.matches('p, ul, ol') || node.querySelector('input, textarea, [contenteditable]'))
        break
      if (node.checkVisibility() && node.innerText) lines.push(node.innerText)
      node = node.nextElementSibling
    }

    return lines
  })

  return text.map(redactAxLabel)
}

export async function download(page, name, destination) {
  const link = page.getByRole('link', exact(name))

  if (!(await one(link))) return 'ambiguous'
  const href = await link.getAttribute('href')

  if (!href) return 'unavailable'
  const expected = new URL(href, page.url())

  if (expected.origin !== new URL(page.url()).origin) return 'blocked'
  const [artifact] = await Promise.all([
    page.waitForEvent('download', {
      predicate: (file) => file.url() === expected.href,
      timeout: 3000,
    }),
    link.click({ timeout: 1200 }),
  ])

  if (await artifact.failure()) return 'uncertain'
  await copyFile(await artifact.path(), destination, constants.COPYFILE_EXCL)

  return 'saved'
}
