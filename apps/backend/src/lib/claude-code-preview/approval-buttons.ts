// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PreviewWait } from './decision-waiter'

/** The frame that puts the buttons on a tool's own approval card. It approves nothing. */
export const approvalButtons = ({
  waitId,
  nativeCuaSummary,
}: Pick<PreviewWait, 'waitId' | 'nativeCuaSummary'>) => ({
  type: 'tool-approval-request',
  toolCallId: waitId,
  approvalId: waitId,
  explainable: true,
  ...(nativeCuaSummary ? { hasNativeCuaSummary: true } : {}),
})
