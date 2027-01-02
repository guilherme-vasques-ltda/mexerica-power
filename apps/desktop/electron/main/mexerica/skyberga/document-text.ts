// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { confirmReason } from './confirm-policy.ts'
import { redactAxLabel } from './decision-redaction.ts'
import { born, coversDates, redactKeepingDates } from './readable-dates.ts'
import { showsPage } from './recipient.ts'
import { matchesProtectedApp, systemApps } from './surface-policy.ts'
import type { AxSnapshot } from './ax-resolver.ts'

type Window = Pick<AxSnapshot, 'appName' | 'bundleId' | 'windowTitle' | 'windowFrame' | 'site'>
/** What is read of a field, before what the AI gets is cut to `SHOWN`. */
const READ = 2048
const SHOWN = 160

type Field = Pick<AxSnapshot['nodes'][number], 'role' | 'frame'>

export function documentText(raw: Record<string, unknown>, { role, frame }: Field, window: Window) {
  if (!frame || raw.enabled === false || !['AXTextArea', 'AXTextField'].includes(role)) return
  const bounds = window.windowFrame

  if (
    frame.x >= bounds.x + bounds.width ||
    frame.y >= bounds.y + bounds.height ||
    frame.x + frame.width <= bounds.x ||
    frame.y + frame.height <= bounds.y ||
    matchesProtectedApp(systemApps, window) ||
    (showsPage(window) && (!window.site || raw.in_web_content !== true))
  )
    return
  const names = [
    raw.title,
    raw.description,
    raw.placeholder,
    raw.automation_id,
    raw.label,
    window.windowTitle,
  ]
    .filter((name): name is string => typeof name === 'string')
    .map((name) => name.slice(0, 2048))

  if (confirmReason({ ...window, role, label: names, url: window.site })) return
  const value =
    raw.value ?? (role === 'AXTextArea' && !raw.title && !raw.description ? raw.label : null)

  if (typeof value !== 'string' || value === raw.placeholder) return
  const excerpt = value.slice(0, READ)

  if (confirmReason({ role, label: excerpt })) return

  // What the field is called counts for every line in it.
  const birth = born(excerpt)
  const cover = (text: string) => redactKeepingDates(text, '', birth)

  return inLines(excerpt, coversDates(names.join(' ')) ? redactAxLabel : cover)
}

const COVERS = [(text: string) => redactKeepingDates(text, '', born(text)), redactAxLabel]

/** Whether the AI gets this text to its end, with what is covered in it marked. */
export const shownWhole = (text: string) =>
  text.length <= READ && COVERS.every((cover) => cover(text).length < SHOWN)

const flat = (text: string) => text.replace(/\s+/gu, ' ').trim()
/** What the AI cannot give back as it was: what is covered, and a tab, which it gets as a space. */
const hidden = (text: string, cover: (text: string) => string) =>
  cover(text).split('[redacted]').length + text.split('\t').length

/**
 * Why `text` is not to be replaced by `wanted`, when the AI got `shown` of the fields of that window.
 * Null when it saw this very text, and takes out nothing that it could not see.
 */
export function unseenIn(text: string, wanted: string, shown: readonly string[]) {
  if (!shownWhole(text)) return 'invalid_request'
  const cover = COVERS.find((one) =>
    shown.some((given) => flat(given) === flat(inLines(text, one))),
  )

  if (!cover) return 'target_changed'

  return hidden(wanted, cover) < hidden(text, cover) ? 'invalid_request' : null
}

/**
 * The covered text with the line breaks the field has. What is covered is decided on the whole text,
 * as a number may go on in the next line: when a line alone would show anything else, it stays as it is.
 */
function inLines(raw: string, cover: (text: string) => string) {
  const covered = cover(raw)
  const exact = raw.replace(/\r\n|[\r\u2028\u2029]/gu, '\n')

  if (
    exact.length <= SHOWN &&
    !/(?!\n)[\p{Cc}\p{Cf}]/u.test(exact) &&
    raw.replace(/[\r\n]/gu, ' ').trim() === covered
  )
    return exact
  const shown = [...covered.matchAll(/\S/gu)]
  const lines: string[] = []
  let at = 0

  for (const line of raw.split(/\r\n|[\r\n\u2028\u2029]/u)) {
    if (at === shown.length) break
    const own = cover(line).match(/\S/gu) ?? []
    const taken = shown.slice(at, at + own.length)
    const [first] = taken
    const last = taken.at(-1)

    if (taken.some(([char], i) => char !== own[i])) return covered
    at += taken.length
    lines.push(first && last ? covered.slice(first.index, last.index + last[0].length) : '')
  }

  return at < shown.length ? covered : lines.join('\n').trim()
}
