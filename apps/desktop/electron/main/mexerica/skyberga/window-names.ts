// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a window says is open in it: how its title begins, or the heading above where a message is
// written.
import { isBrowser, plain, showsPage } from './recipient.ts'

import type { AxSnapshot } from './ax-resolver.ts'

const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField'])
/** One item among others, or something to press. */
const ITEMS = new Set([
  'AXButton',
  'AXCell',
  'AXLink',
  'AXList',
  'AXOutline',
  'AXRow',
  'AXTable',
  ...FIELDS,
])
// A comma or "&" joins people of a group, so it never splits a name from another.
const BETWEEN = / [-–—·•/] |\||: /u

/** What the title says is open, or nothing when it only names the program or the site. */
function titleNames(snapshot: AxSnapshot): string[] {
  const app = plain(snapshot.appName)
  const title = snapshot.windowTitle
    .replace(/\s+/gu, ' ')
    .replace(/^\(\d+\+?\)\s*/u, '')
    .replace(/ \(DM\)(?= [-–—]|$)/iu, '')
  // A count of unread messages names nobody.
  const parts = title
    .split(BETWEEN)
    .map(plain)
    .filter((part) => part && !/^\p{Nd}+\+?$/u.test(part))
  const page = showsPage(snapshot)
  const end = page ? parts.findIndex(isBrowser) : -1
  const own = end < 0 ? parts : parts.slice(0, end)
  const [first] = own

  if (!first || first === app || (page && own.length < 2)) return []

  return page ? [first] : [first, plain(title)]
}

/**
 * Among several headings, as the name of the site and the one of the conversation, the one that the
 * place to write says too: "Message Ana". Its label is left out, as it may be what is typed there.
 */
function addressed(snapshot: AxSnapshot, headings: ReadonlySet<string>): string[] {
  const [site, name] = headings

  if (!showsPage(snapshot) || headings.size !== 2 || !name || site !== plain(snapshot.windowTitle))
    return []
  const fields = snapshot.nodes.filter(({ role }) => role === 'AXTextArea')
  const field = fields[0]

  if (fields.length !== 1 || !field || field.enabled === false) return []
  const places = [field.title, field.description].filter(Boolean)
  const addresses = /^(?:write to|message|escreva para|mensagem para|escribe a|mensaje para) (.+)$/u

  return places.length &&
    places.every((place) => plain(addresses.exec(plain(place!))?.[1] ?? '') === name)
    ? [name]
    : []
}

/** The names this window gives to what is open in it. Two answers that do not agree give none. */
export function openNames(snapshot: AxSnapshot): string[] {
  if (snapshot.bundleId === 'msedge' && snapshot.windowsEditing) {
    const name = plain(snapshot.windowsHeadings?.recipient ?? '')

    return name ? [name] : []
  }
  const { appName, nodes } = snapshot
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const isItem = (parent: number | null) => {
    for (let at = parent, depth = 0; at !== null && depth < 64; depth++) {
      const node = byIndex.get(at)

      if (!node) return false
      if (ITEMS.has(node.role)) return true
      at = node.parent_index
    }

    return false
  }
  const composer = nodes.findLastIndex(({ role }) => FIELDS.has(role))
  const headings = new Set(
    nodes
      .slice(0, Math.max(composer, 0))
      .filter(({ role, parent_index }) => role === 'AXHeading' && !isItem(parent_index))
      .map(({ label, title, description }) => plain(label || title || description || ''))
      .filter((name) => name && name !== plain(appName)),
  )
  const titled = titleNames(snapshot)

  if (!titled.length) return headings.size === 1 ? [...headings] : addressed(snapshot, headings)

  // One that repeats the whole title adds nothing to it, and does not outweigh another name.
  const others = [...headings].filter((name) => name !== plain(snapshot.windowTitle))

  return others.length === 0 || titled.some((name) => headings.has(name)) ? titled : []
}
