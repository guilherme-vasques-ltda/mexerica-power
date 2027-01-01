// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An event of a calendar is only kept when its panel closes: with it open, nothing is done yet.
import { FIELDS } from './single-field.ts'

import type { AxSnapshot } from './ax-resolver.ts'

/** Something is being written in a panel that opened over the window. */
export function editorOpen({ nodes }: AxSnapshot) {
  const inside = new Set<number>()

  return nodes.some(({ index, role, parent_index }) => {
    if (role !== 'AXPopover' && (parent_index === null || !inside.has(parent_index))) return false
    inside.add(index)

    return FIELDS.has(role)
  })
}
