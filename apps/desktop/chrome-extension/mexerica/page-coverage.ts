import { chrome } from '../chrome-api.ts'
import { protectedField, visible } from '../sensitive-fields.ts'

export const FIELD =
  'input, textarea, select, [contenteditable], [role="textbox"], [role="spinbutton"]'
const MAX_NODES = 2000
const STRUCTURE = 'iframe, frame, object, embed'

type Dom = NonNullable<typeof chrome.dom>

export function rendered(node: HTMLElement): HTMLElement | null {
  if (visible(node)) return node
  if (
    node instanceof HTMLInputElement &&
    (node.type === 'checkbox' || node.type === 'radio') &&
    !node.closest('[inert], [hidden], [aria-hidden="true"]')
  ) {
    const label = Array.from(node.labels ?? []).find(visible)

    return label?.control === node ? label : null
  }

  return null
}

function hasSensitive(root: Document | ShadowRoot): boolean {
  const fields = root.querySelectorAll(FIELD)

  return (
    fields.length > MAX_NODES ||
    Array.from(fields).some((field) => {
      if (!(field instanceof HTMLElement)) return false
      const drawn =
        field.checkVisibility({ visibilityProperty: true }) &&
        !field.closest('[hidden], [inert], [aria-hidden="true"]')

      return (drawn || rendered(field) !== null) && protectedField(field, true)
    })
  )
}

function coverage(doc: Document, dom: Dom | undefined, owns: (node: Element) => boolean) {
  const all = doc.querySelectorAll('*')
  const nodes = Array.prototype.slice.call(all, 0, MAX_NODES) as Element[]
  const opaque = new Set<Element | ShadowRoot>()
  let protectedFields = hasSensitive(doc)

  for (const node of nodes) {
    if (owns(node)) continue
    if (node.matches(STRUCTURE) || node.localName.includes('-')) opaque.add(node)
    const root =
      (node instanceof HTMLElement && dom?.openOrClosedShadowRoot(node)) || node.shadowRoot

    if (root) {
      opaque.add(root)
      if (hasSensitive(root)) protectedFields = true
    }
  }

  return {
    nodes,
    opaque,
    protectedFields,
    cut: !dom || all.length > MAX_NODES || opaque.size > 0,
  }
}

export function inspectPage(
  doc: Document,
  dom = chrome?.dom,
  owns: (node: Element) => boolean = () => false,
) {
  const local = coverage(doc, dom, owns)
  let parent = doc
  let cut = local.cut
  const opaque = new Set(local.opaque)

  for (let depth = 0; depth < 10; depth++) {
    const window = parent.defaultView

    if (!window || local.protectedFields) return null
    if (window === window.top) return { nodes: local.nodes, cut, opaque }
    const frame = window.frameElement

    if (!frame) return null
    parent = frame.ownerDocument
    const ancestor = coverage(parent, dom, owns)

    if (ancestor.protectedFields) return null
    cut ||= ancestor.cut
    for (const part of ancestor.opaque) opaque.add(part)
  }

  return null
}
