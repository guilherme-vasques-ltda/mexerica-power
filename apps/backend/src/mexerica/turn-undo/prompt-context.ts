// What Mexerica adds to each `session/prompt` context (MEP-900, MEP-1305), kept here so the
// runtime turn in `agent-chat-runtime.ts` passes it with one line.
import { conversationWatchdogs } from '@/mexerica/mcp-extras/watchdog-registry'

import { turnUndoContext } from './meta'

type TurnArgs = Parameters<typeof turnUndoContext>[0] & {
  executionId?: string
  publicSearchRevision?: string
  signal?: AbortSignal
  ownRequest?: string
}

export function mexericaPromptContext(
  args: TurnArgs,
  session: Parameters<typeof conversationWatchdogs>[0],
) {
  return {
    ...(args.executionId ? { executionId: args.executionId } : {}),
    ...(args.publicSearchRevision && args.signal
      ? { publicSearch: { revision: args.publicSearchRevision, signal: args.signal } }
      : {}),
    onWatchdog: conversationWatchdogs(session),
    turn: turnUndoContext(args),
    ownRequest: args.ownRequest,
  }
}
