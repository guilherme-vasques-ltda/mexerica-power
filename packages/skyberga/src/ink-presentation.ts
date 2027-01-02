// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { InkOp } from './ink.ts'

export type InkPresentation = 'written' | 'guide' | 'written-guide' | 'suggestion'

export function inkMatchesPresentation(ops: readonly InkOp[], presentation: InkPresentation) {
  return ops.every((op) => {
    if (op.op === 'clear' || op.op === 'erase') return true
    if (presentation === 'written') return op.op === 'text'
    if (presentation === 'written-guide')
      return (
        op.op === 'text' ||
        (['box', 'ellipse', 'arrow'].includes(op.op) && !('label' in op && op.label))
      )

    return (
      !('text' in op) &&
      !('icon' in op && op.icon) &&
      (presentation === 'guide' || !('label' in op && op.label))
    )
  })
}
