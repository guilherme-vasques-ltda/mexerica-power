// Writes the tamper-evident audit journal; the chain, hash and redaction logic is in @/lib/journal.
// Bots run in their own runtime, so the server journals each call from the updates of its turn.
// The call may be over by then: a failed write is logged and cannot stop it.

export { MUTATING_TOOL_NAMES } from './journal-capture/helpers'
export { AgentJournal } from './journal-capture/journal'
export { journalPlanDecision } from './journal-capture/plan-decision'
export { journalTurnTools } from './journal-capture/turn'

export type { AgentJournalInit, ToolAuthorization } from './journal-capture/types'
