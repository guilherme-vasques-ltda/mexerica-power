// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A page that is a form of one field and one button, told apart from a message box.
import { DATES } from './named-alike.ts'
import { formPair } from './recipient.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { WorkStep } from './work-step.ts'

export const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField'])

/** Whether a node is inside a field: what was typed shows there too. */
export function insideField({ nodes }: AxSnapshot, editing?: AxSnapshot['windowsEditing']) {
  const byIndex = new Map(nodes.map((node) => [node.index, node]))

  return (parent: number | null, visible?: number) => {
    for (let at = parent, depth = 0; at !== null && depth < 64; depth++) {
      const node = byIndex.get(at)

      if (!node) return false
      if (
        node.role === 'AXSecureTextField' ||
        DATES.has(node.role) ||
        (FIELDS.has(node.role) &&
          !(
            node.windowsChoiceGroup &&
            visible !== undefined &&
            byIndex.get(visible)?.windowsChoice
          ))
      )
        return true
      if (editing?.writable.has(at) && !editing.namedChoices.has(visible ?? -1)) return true
      at = node.parent_index
    }

    return false
  }
}

export function singleField(nodes: AxSnapshot['nodes'], title: string) {
  const controls = nodes.filter(
    ({ role }) => FIELDS.has(role) || /Button$|^AXSecureTextField$/u.test(role),
  )
  const [field, button] = controls

  if (
    controls.length !== 2 ||
    field?.role !== 'AXTextField' ||
    button?.role !== 'AXButton' ||
    field.enabled === false ||
    button.enabled === false
  )
    return
  // With no name of its own, people read the text right before it as one.
  const before = nodes.findLast(({ role, index }) => role === 'AXStaticText' && index < field.index)
  const label = field.title || field.description || before?.label
  const headings = nodes.filter(({ role }) => role === 'AXHeading')
  const [heading] = headings

  if (!label || headings.length !== 1 || !heading) return
  const [area, another] = nodes.filter(({ role }) => role === 'AXWebArea')
  const names = [title, area?.label || area?.title || area?.description]

  // A browser may add its own name to that of the window, and the page keeps its title.
  if (!area || another || !names.includes(heading.label || heading.title)) return
  if (nodes.some(({ role }) => role === 'AXList' || role === 'AXTable' || role === 'AXLog')) return
  if (
    !nodes.some(
      (item) => item.role === 'AXStaticText' && item.label === label && item.index < field.index,
    )
  )
    return

  return formPair(label, button.title || button.label || button.description || '')
}

/** A window without what one field holds, by the name a step gives it. Null when it is not one field. */
export function withoutText(snapshot: AxSnapshot, { selector }: WorkStep): AxSnapshot | null {
  const name = selector?.redactedLabel
  const [field, another] = snapshot.nodes.filter(
    ({ role, title, description }) =>
      FIELDS.has(role) && role === selector?.role && !!name && [title, description].includes(name),
  )

  if (!field || another) return null
  const held = new Set([field.index])
  const nodes = snapshot.nodes.filter(({ index, parent_index }) => {
    if (parent_index === null || !held.has(parent_index)) return true
    held.add(index)

    return false
  })

  return {
    ...snapshot,
    nodes: nodes.map((node) => (node === field ? { ...node, label: '' } : node)),
  }
}
