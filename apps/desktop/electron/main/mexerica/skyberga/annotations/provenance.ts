// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { InkOp } from '../../../../../../../packages/skyberga/src/v1.5.ts'
import type { InkPresentation } from '../ink-geometry.ts'

export function inkMatchesPresentation(ops: readonly InkOp[], presentation: InkPresentation) {
  return ops.every((op) => {
    if (op.op === 'clear' || op.op === 'erase') return true
    if (presentation === 'written') return op.op === 'text'

    return (
      !('text' in op) &&
      !('icon' in op && op.icon) &&
      (presentation === 'guide' || !('label' in op && op.label))
    )
  })
}
