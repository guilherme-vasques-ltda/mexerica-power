// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createContext } from 'react'

import type { AgentApprovalCard } from '../../../api/agent-input-request'
import type { PendingToolApproval } from '../../channels/toolApprovals'
import type { ToolPart } from './parts'

export const ApprovalSelectionContext = createContext<{
  tools: ReadonlyMap<string, ToolPart>
  fallback?: AgentApprovalCard
  others: PendingToolApproval[]
  select: (waitId: string) => void
} | null>(null)
