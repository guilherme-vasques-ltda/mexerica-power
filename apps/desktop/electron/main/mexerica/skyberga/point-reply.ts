// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  PointPasteFacts,
  PointReplyCommand,
  PointReplyResult,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.2.ts'

export type PointWindow = PointPasteFacts['expectedWindow']
export type LivePointPaste = Omit<PointPasteFacts, 'expectedWindow'> & { allowed: boolean }
type PointPaste = () => boolean | Promise<boolean>
type PreparedPaste = PointPaste | { write: PointPaste; discard: () => void }
export type PointReplyActions = {
  copy: (text: string) => void
  /** Sample guard, protected-app policy, focused window and dedicated permission in main. */
  pasteFacts?: (grant: SkybergaGrant, target: PointWindow) => LivePointPaste | null
  /** Prepare the dedicated executor without effects. Main authorizes again before the synchronous write. */
  preparePaste?: (
    text: string,
    target: PointWindow,
    signal: AbortSignal,
  ) => Promise<PreparedPaste | null> | PreparedPaste | null
  openConversation?: (context: {
    conversationId: string
    sessionId: string
    generation: number
    replyId: string
  }) => void
}

export function pointReplyFailure(
  { sessionId, generation, replyId, action }: PointReplyCommand,
  reason: Exclude<PointReplyResult, { ok: true }>['reason'],
): PointReplyResult {
  // The five destination reasons are reserved for paste by the wire contract.
  if (action === 'paste_to_target')
    return { sessionId, generation, replyId, action, ok: false, reason }

  return {
    sessionId,
    generation,
    replyId,
    action,
    ok: false,
    reason:
      reason === 'stale_generation' || reason === 'stale_reply' || reason === 'policy_denied'
        ? reason
        : 'comm_error',
  }
}
