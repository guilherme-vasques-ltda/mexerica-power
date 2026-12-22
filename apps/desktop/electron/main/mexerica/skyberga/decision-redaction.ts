// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isDeepStrictEqual } from 'node:util'

import { BUTTON_LABELS } from './button-labels.ts'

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

export function redactAxLabel(text: string): string {
  const clean = text
    .normalize('NFKC')
    .slice(0, 2048)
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
    .slice(0, 160)
}

// Outbound labels come only from this fixed vocabulary. Pattern matching alone cannot
// distinguish a person's name, a spelled-out date or a street address from a UI label.
const plain = (text: string) =>
  text.normalize('NFKC').toLowerCase().replaceAll('’', "'").replace(/\s+/gu, ' ').trim()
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
  const clean = plain(redactAxLabel(text)).replace(/(?<=[^.\s])\s*\.{3}$/u, '')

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

/** Two controls that read the same to the provider: choosing between them would be a guess. */
export const looksSame = (a: AxText, b: AxText) =>
  isDeepStrictEqual(exportAxNode(a), exportAxNode(b))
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
