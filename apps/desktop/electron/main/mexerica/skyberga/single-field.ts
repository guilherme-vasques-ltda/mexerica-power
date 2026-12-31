// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A page that is a form of one field and one button, told apart from a message box.
import { formPair } from './recipient.ts'

import type { AxSnapshot } from './ax-resolver.ts'

export const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField'])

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
  const label = field.title || field.description
  const headings = nodes.filter(({ role }) => role === 'AXHeading')
  const [heading] = headings

  if (!label || headings.length !== 1 || !heading || (heading.label || heading.title) !== title)
    return
  if (nodes.filter(({ role }) => role === 'AXWebArea').length !== 1) return
  if (nodes.some(({ role }) => role === 'AXList' || role === 'AXTable' || role === 'AXLog')) return
  if (
    !nodes.some(
      (item) => item.role === 'AXStaticText' && item.label === label && item.index < field.index,
    )
  )
    return

  return formPair(label, button.title || button.label || button.description || '')
}
