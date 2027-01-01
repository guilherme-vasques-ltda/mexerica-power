// A session whose own history is gone from the computer: Pi opens an empty one in its place and says
// nothing, so its adapter (apps/runtime/image/acp-shim.mjs) hands the first prompt back instead.
import { acpErrorCode, OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'

const HISTORY_GONE = -32012

/** Tells the adapter that this server sends such a prompt again, with the history it keeps. */
export const RESENDS_HISTORY_ENV = { MEXERICA_RESENDS_HISTORY: '1' }

/** The agent never read the prompt: it has nothing of the conversation the prompt goes on. */
export const historyGone = (error: unknown) =>
  error instanceof OpenAbRpcError && acpErrorCode(error) === HISTORY_GONE
