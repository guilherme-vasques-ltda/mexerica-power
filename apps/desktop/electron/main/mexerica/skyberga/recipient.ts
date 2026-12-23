// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Who a message goes to. The Bot says who it is for, and only the window can say who is open: its
// title, or the heading right above where the message is written. A name anywhere else, such as in a
// list of conversations or inside a message, proves nothing.
import type { AxSnapshot } from './ax-resolver.ts'
import type { WorkStep } from './work-step.ts'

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
const BETWEEN = / [-–—·•/] |[()[\]|]|: /u

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^[@#]/u, '')

/** The names this window gives to what is open in it. */
export function openNames({ appName, nodes, windowTitle }: AxSnapshot): string[] {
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
  const heading = nodes
    .slice(0, Math.max(composer, 0))
    .findLast(({ role, parent_index }) => role === 'AXHeading' && !isItem(parent_index))
  const app = plain(appName)

  return [
    windowTitle,
    ...windowTitle.replace(/\s+/gu, ' ').split(BETWEEN),
    heading?.label || heading?.title || heading?.description || '',
  ]
    .map(plain)
    .filter((name) => name && name !== app)
}

/** What the steps from `index` on send, up to the first one that is not typing. */
function sending(steps: readonly WorkStep[], index: number) {
  const end = steps.findIndex((step, at) => at >= index && step.step?.action !== 'type_text')
  const step = steps[end]

  return step?.ends ? { step, end } : null
}

/** In a message being composed, the steps themselves write who it is for. */
function writesRecipient(steps: readonly WorkStep[], end: number, name: string) {
  for (let at = end - 1; at >= 0; at--) {
    const { step, selector } = steps[at]!

    if (step?.action !== 'type_text') return false
    if (selector?.role !== 'AXTextArea' && plain(step.args.text) === name) return true
  }

  return false
}

/**
 * The name the window has to show before the step at `index` types or sends: null when it needs
 * none. Its `name` is null when a message says nothing of who it is for. A button only known by its
 * name, such as Reply or Share, counts as sending once there is text: `written`, by earlier steps.
 */
export function recipientOf(
  steps: readonly WorkStep[],
  index: number,
  written: boolean,
): { name: string | null } | null {
  const next = sending(steps, index)

  if (!next || next.step.mark?.what === 'form') return null
  const { ends, marked, recipient } = next.step

  if (recipient === null) {
    const sends = marked || written || steps[next.end - 1]?.step?.action === 'type_text'

    return ends === 'send' && sends ? { name: null } : null
  }
  const name = plain(recipient)

  return writesRecipient(steps, next.end, name) ? null : { name }
}
