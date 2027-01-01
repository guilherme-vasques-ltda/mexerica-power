import { namesSecret } from '../saved/secrets.ts'
import { tellsSecret } from '../saved/told-secret.ts'
import { redactAxLabel } from '../decision-redaction.ts'
import type { WebContents } from 'electron'

const CORNER_WORLD = 1104

type PageFacts = { kind: 'blocked' | 'credential' } | { kind: 'ready'; lines: string[] }

const VISIBLE_PAGE = String.raw`(readText) => {
  const marked = globalThis
  marked.cornerProtected ??= new WeakSet()
  const seen = marked.cornerProtected
  const visible = (element) =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    element.getClientRects().length > 0
  const credential = /password|passcode|passphrase|totp|otp|(?:^|\s)cc-|senha/u
  const code = /one.?time.?code|auth.?code|verification.?code|security.?code|c[oó]digo.{0,18}verifica/u
  const fields = document.querySelectorAll('input, textarea, [contenteditable], [role="textbox"]')

  if (
    document.readyState === 'loading' ||
    !document.body ||
    document.querySelector('iframe, frame, portal, fencedframe') ||
    fields.length > 150
  )
    return { kind: 'blocked' }
  for (const field of fields) {
    const attributes = ['type', 'autocomplete', 'name', 'id', 'aria-label', 'placeholder']
      .map((name) => field.getAttribute(name)?.toLowerCase() ?? '')
      .join(' ')
    const labels =
      field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
        ? [...(field.labels ?? [])].map((label) => label.textContent?.toLowerCase()).join(' ')
        : ''

    const description = attributes + ' ' + labels

    if (credential.test(description) || code.test(description)) seen.add(field)
    if (seen.has(field) && visible(field)) return { kind: 'credential' }
  }
  if (!readText) return { kind: 'ready', lines: [] }

  const editable = 'input, textarea, select, option, [role="textbox"], [contenteditable]'
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const lines = []
  let length = 0
  let nodes = 0

  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (++nodes > 4000) return { kind: 'blocked' }
    const parent = node.parentElement

    if (
      !parent ||
      parent.closest(editable + ', script, style, noscript, template, [aria-hidden="true"]') ||
      !visible(parent)
    )
      continue
    const line = node.textContent?.replace(/\s+/gu, ' ').trim()

    if (!line) continue
    length += line.length
    if (length > 4000 || lines.length > 150) return { kind: 'blocked' }
    lines.push(line)
  }

  return { kind: 'ready', lines }
}`

export async function inspectCornerPage(
  page: WebContents,
  current: () => boolean,
  readText: boolean,
): Promise<PageFacts> {
  if (!current() || page.isDestroyed()) return { kind: 'blocked' }
  try {
    const frame = page.mainFrame

    if (frame.framesInSubtree.length !== 1) return { kind: 'blocked' }
    const facts: PageFacts = await page.executeJavaScriptInIsolatedWorld(CORNER_WORLD, [
      { code: `(${VISIBLE_PAGE})(${String(readText)})` },
    ])

    if (!current() || page.isDestroyed() || frame !== page.mainFrame) return { kind: 'blocked' }
    if (facts.kind === 'credential') return { kind: 'credential' }
    if (facts.kind !== 'ready') return { kind: 'blocked' }
    if (facts.lines.some((line) => namesSecret(line) || tellsSecret(line)))
      return { kind: 'blocked' }

    return { kind: 'ready', lines: facts.lines.map(redactAxLabel).filter(Boolean) }
  } catch {
    return { kind: 'blocked' }
  }
}
