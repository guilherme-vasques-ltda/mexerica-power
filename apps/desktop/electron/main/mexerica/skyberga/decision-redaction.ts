// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isDeepStrictEqual } from 'node:util'

import { BUTTON_LABELS } from './button-labels.ts'
import { careOf, negatesAction } from './careful-labels.ts'
import { paysNow } from './pay-labels.ts'

const secretField =
  /\b(?:password|passwd|passphrase|pin|senha|secret|segredo|api[ _-]?key|token|authorization|chave)\b/giu

function redactNamedSecrets(text: string): string {
  let result = ''
  let cursor = 0

  for (const match of text.matchAll(secretField)) {
    if (match.index < cursor) continue

    result += text.slice(cursor, match.index) + '[redacted]'
    const remainder = text.slice(match.index + match[0].length)
    const suffix = remainder
      .trimStart()
      .replace(/^(?:[:=]|is(?=\s)|é(?=\s))/iu, '')
      .trimStart()
    const value = /^["'][^"']*["']|^\S+/u.exec(suffix)?.[0] ?? ''

    cursor = match.index + match[0].length + remainder.length - suffix.length + value.length
  }

  return result + text.slice(cursor)
}

export const redactAxLabel = (text: string) => redactLine(text).slice(0, 160)

export const LINE_MAX = 2048

/** The same, with nothing cut from a line of up to `LINE_MAX`. */
export function redactLine(text: string): string {
  const clean = text
    .normalize('NFKC')
    .slice(0, LINE_MAX)
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')

  return redactNamedSecrets(clean)
    .replace(/\b(?:bearer\s+)?eyJ[\w-]+(?:\.[\w-]+){1,2}\b/gi, '[redacted]')
    .replace(
      /\b(?:bearer\s+)?(?:sk|ghp|gho|xox[baprs]|AIza|AKIA|mcp)[_-]?[\w-]{12,}\b/gi,
      '[redacted]',
    )
    .split(/(\s+)/u)
    .map((word) =>
      word.includes('@') && word.includes('.', word.indexOf('@') + 1) ? '[redacted]' : word,
    )
    .join('')
    .replace(
      /(?<![\p{L}\p{N}])\p{Nd}{1,4}[-./]\p{Nd}{1,2}[-./]\p{Nd}{1,4}(?!\p{Nd})/gu,
      '[redacted]',
    )
    .replace(/(?:\+?\p{Nd}[ .()-]?){7,}/gu, '[redacted]')
    .replace(/\b[A-Za-z0-9_=-]{24,}\b/g, '[redacted]')
    .replace(/\b(?:https?:\/\/|file:\/\/)\S+/gi, '[redacted]')
    .trim()
}

// Outbound labels come only from this fixed vocabulary. Pattern matching alone cannot
// distinguish a person's name, a spelled-out date or a street address from a UI label.
const plain = (text: string) =>
  text.normalize('NFKC').toLowerCase().replaceAll('’', "'").replace(/\s+/gu, ' ').trim()
const ellipsis = /(?<=[^.\s])\s*\.{3}$/u
const vocabulary = Object.values(BUTTON_LABELS)
  .flatMap((labels) => labels.split(/[,\n]/u))
  .map(plain)
  .filter(Boolean)
const knownLabels = new Set(vocabulary.map((label) => label.replaceAll('*', '').trim()))
const mixedLabels = vocabulary
  .filter((label) => label.includes('*'))
  .map((label) => label.split('*') as [before: string, after: string])

/** The known part of a label. Everything else leaves as "[redacted]", never as it was. */
export function exportAxLabel(text: string): string {
  const clean = plain(redactAxLabel(text)).replace(ellipsis, '')

  if (!clean || knownLabels.has(clean)) return clean
  const mixed = mixedLabels.find(
    ([before, after]) =>
      clean.length > before.length + after.length &&
      clean.startsWith(before) &&
      clean.endsWith(after),
  )

  return mixed ? mixed.join('[redacted]') : '[redacted]'
}

type AxText = { role: string; label?: string; title?: string; description?: string }

/** What the provider sees of a control. */
export const exportAxNode = ({ role, label, title, description }: AxText) => ({
  role,
  label: exportAxLabel(label ?? title ?? ''),
  description: exportAxLabel(description ?? ''),
  title: exportAxLabel(title ?? ''),
})

/** The words exportAxLabel covers, as they were. They are compared on this Mac and never leave it. */
function coveredWords(text: string): string | null {
  const shown = exportAxLabel(text)

  if (!shown.includes('[redacted]')) return null
  const [before = '', after = ''] = shown.split('[redacted]')
  const clean = plain(text).replace(ellipsis, '')
  const covered =
    clean.length >= before.length + after.length &&
    clean.startsWith(before) &&
    clean.endsWith(after)
      ? clean.slice(before.length, clean.length - after.length)
      : clean

  const words = covered.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)

  return ` ${words.join(' ') || covered} `
}

// Scripts that join words, or glue particles to a name, give no safe word edge to test.
const letter =
  '(?![\\p{scx=Han}\\p{scx=Hira}\\p{scx=Kana}\\p{scx=Hang}\\p{scx=Thai}\\p{scx=Laoo}\\p{scx=Khmr}\\p{scx=Mymr}])[\\p{L}\\p{M}\\p{N}]'
const wordBefore = new RegExp(`${letter}[^\\s\\p{L}\\p{M}\\p{N}]?$`, 'u')
const wordAfter = new RegExp(`^[^\\s\\p{L}\\p{M}\\p{N}]?${letter}`, 'u')
const joined = (left: string, right: string) =>
  wordBefore.test(left.slice(-4)) && wordAfter.test(right.slice(0, 4))

const hasWord = /[\p{L}\p{M}\p{N}]/u
const letterEnds = new RegExp(`${letter}$`, 'u')
const letterStarts = new RegExp(`^${letter}`, 'u')
const restOfWord = new RegExp(`^(?:${letter}|')+`, 'u')
// Slavic verbs that only gain a prefix: "instaluj" and "zainstaluj" are the same button.
const sameVerb = /(?:^|\s)(?:za|за)$/u

const undecorated = (text: string) => text.replace(/^[^\p{L}\p{N}]*/u, '')
const beginning = (text: string) => /^[\p{L}\p{M}\p{N}\p{Pd}']+/u.exec(text)?.[0] ?? ''

/** The name of a known action that a text opens with: "send" in "Send a message", and not "shared". */
export function actionOpening(text: string): string | null {
  const first = beginning(undecorated(text.normalize('NFKC').toLowerCase()))

  return knownLabels.has(first) ? first : null
}

const ending = (text: string) => text.slice(-128).trim().split(/\s+/u).slice(-2).join(' ')
// A click on these opens an item, such as a conversation. Any other role may act.
const itemRoles = new Set(['AXRow', 'AXCell'])

/**
 * Whether a button found by a part of its name is the one asked for. A part is enough ("file" finds
 * "open file"), except where a wrong click costs: a button that sends to someone else, "ana" in
 * "send to anabela"; or deletes when the request does not say so, "move" in "move to trash"; or
 * does the opposite, "save" in "don't save"; or that only holds the same letters, "ver" in
 * "remover". Another text may be the only place that says a button deletes. In a list item
 * that starts with the name asked for, those words are only a preview: "ana, i'll delete the file".
 */
export function standsIn(request: string): (text: string, node?: Partial<AxText>) => boolean {
  const known = !exportAxLabel(request).includes('[redacted]')
  const action = plain(request)
  const asked = careOf(action)
  const exact = !known && /[\p{N}@]/u.test(request)

  const reverts = (hint: string) => {
    const care = careOf(hint)

    return (
      (!asked.deletes && (care.deletes || (care.trashes && !asked.trashes))) ||
      (care.undoes && !asked.undoes)
    )
  }

  return (text, { role = '', label = '', title = '', description = '' } = {}) => {
    const main = plain(text)
    const care = careOf(main)
    const others = [label, title, description].map(plain).filter((other) => other !== main)
    const deletes = care.deletes && !asked.deletes
    const differs = others.some((other) => {
      const hint = undecorated(other)
      const first = beginning(hint)

      return (
        reverts(first) ||
        reverts(ending(hint)) ||
        (!asked.sends &&
          ((knownLabels.has(first) && careOf(first).sends) || paysNow(hint, true))) ||
        (!asked.denies && negatesAction(hint, action))
      )
    })
    const undoes = care.undoes && !asked.undoes
    const sends = known && care.sends && !asked.sends
    const whole = !known && (care.sends || care.deletes || exact)

    for (let at = text.indexOf(request); at >= 0; at = text.indexOf(request, at + 1)) {
      const before = text.slice(0, at)
      const after = text.slice(at + request.length)

      if (
        letterEnds.test(before.slice(-2)) &&
        letterStarts.test(request) &&
        !sameVerb.test(before.slice(-3))
      )
        continue
      const opens = itemRoles.has(role) && !known && !hasWord.test(before)

      if (sends || ((deletes || differs) && !opens)) continue
      // Some languages put the verb last. Earlier on, it is part of a message.
      if (
        undoes &&
        !opens &&
        (known || hasWord.test(before) || careOf(plain(ending(after))).undoes)
      )
        continue
      const trashes = care.trashes && !asked.deletes && !opens

      if (care.denies || trashes) {
        const said = careOf(plain(request + (restOfWord.exec(after)?.[0] ?? '')))

        if (care.denies && !said.denies) continue
        if (trashes && !said.trashes) continue
      }
      if (!whole || (!joined(before, request) && !joined(request, after))) return true
    }

    return false
  }
}

const nameOf = ({ label, title, description }: AxText) => label || title || description || ''

/**
 * Why the provider's choice cannot be trusted, or null. It saw covered text, so a control that
 * read the same as another, or that lacks the words the request had covered, was only a guess.
 */
export function choiceDoubt(
  request: string,
  chosen: AxText,
  all: readonly AxText[],
): 'target_ambiguous' | 'target_not_found' | null {
  const others = all.filter((node) => node !== chosen)
  const seen = exportAxNode(chosen)

  if (others.some((node) => isDeepStrictEqual(exportAxNode(node), seen))) return 'target_ambiguous'
  const asked = coveredWords(request)

  if (asked === null) return null
  const carries = (node: AxText) => !!coveredWords(nameOf(node))?.startsWith(asked)

  if (!carries(chosen)) return 'target_not_found'
  const name = exportAxLabel(nameOf(chosen))

  return others.some((node) => carries(node) && exportAxLabel(nameOf(node)) === name)
    ? 'target_ambiguous'
    : null
}

const exportableRoles = new Set([
  'AXButton',
  'AXCheckBox',
  'AXComboBox',
  'AXDisclosureTriangle',
  'AXImage',
  'AXIncrementor',
  'AXLink',
  'AXMenu',
  'AXMenuBar',
  'AXMenuBarItem',
  'AXMenuButton',
  'AXMenuItem',
  'AXPopUpButton',
  'AXRadioButton',
  'AXRadioGroup',
  'AXScrollBar',
  'AXSegmentedControl',
  'AXSlider',
  'AXSwitch',
  'AXTab',
  'AXTabGroup',
  'AXToggle',
  'AXToolbar',
  'AXWindow',
])

export const isExportableRole = (role: string) => exportableRoles.has(role)
