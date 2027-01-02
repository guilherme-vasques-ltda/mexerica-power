// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redactedBeside, withBeside } from './beside.ts'
import { DATES, optionTwins } from './named-alike.ts'
import { redactKeepingReceipt } from './receipt-number.ts'
import { FIELDS, insideField } from './single-field.ts'
import { provenFieldLabels } from './windows-headings.ts'

import type { AxSnapshot } from './ax-resolver.ts'

export function windowControls(snapshot: AxSnapshot, birth: boolean) {
  const typed = insideField(snapshot, snapshot.windowsEditing)
  const captions = provenFieldLabels(snapshot)
  const twins = optionTwins(snapshot.nodes)
  let above = ''

  return snapshot.nodes.flatMap((node) => {
    const { role, label, title, description, enabled, parent_index, index } = node

    if (role === 'AXSecureTextField' || enabled === false || typed(parent_index, index)) return []
    if (twins.has(index)) return []
    if (snapshot.windowsEditing?.hideLabel.has(index)) return []
    const fixedLabel =
      FIELDS.has(role) && !node.windowsChoiceGroup
        ? (snapshot.windowsEditing?.fileNames.get(index) ?? captions.get(index))
        : label
    const text = fixedLabel || title || description || ''
    const own = redactKeepingReceipt(text, above, birth)
    const name = own && withBeside(own, redactedBeside(snapshot.nodes, node, birth))

    above = text

    return name || FIELDS.has(role) || DATES.has(role)
      ? [
          {
            role,
            label: name,
            ...(node.on !== undefined && { on: node.on }),
            ...(node.text && { text: node.text }),
          },
        ]
      : []
  })
}
