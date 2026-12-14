// The server marker of the BERGA conversation, kept free of heavy imports so the core
// conversation stores can check it without an import cycle. Only the server sets it,
// on insert: a title, a face or a prompt never makes a conversation BERGA.
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

// Beside the other check a delivery between conversations passes, for the thread bridge.
export { passVoiceMark } from '@/mexerica/voice/relay/origin'

export const BERGA_SOURCE = 'agent.berga'

/** The name people see for Berga: its chat's title and the sender of what it posts. */
export const BERGA_NAME = 'Berga'

/** Every conversation but BERGA's, as a Mongo filter. */
export const NOT_BERGA = { 'metadata.source': { $ne: BERGA_SOURCE } } as const

export type BergaScope = { teamId: string; userId: string }

export function isBerga(
  conversation: { metadata?: { source?: unknown } | null } | null | undefined,
): boolean {
  return conversation?.metadata?.source === BERGA_SOURCE
}

export async function isBergaSession(sessionId: string | null | undefined): Promise<boolean> {
  if (!sessionId) return false
  let conversations

  try {
    conversations = agentConversations()
  } catch {
    // No database yet: no conversation can be read or changed either.
    return false
  }
  const found = await conversations.findOne(
    { sessionId, 'metadata.source': BERGA_SOURCE },
    { projection: { 'metadata.source': 1 } },
  )

  return isBerga(found)
}

export type BergaProtectedAction =
  | 'archive'
  | 'convert'
  | 'share'
  | 'reparent'
  | 'rename'
  | 'instructions'
  | 'credentials'
  | 'full_access'
  | 'agent_access'
  | 'transcript'

const REASONS: Record<BergaProtectedAction, string> = {
  archive: 'Berga stays open: it cannot be archived.',
  convert: 'Berga is not a Bot and cannot become one.',
  share: 'Each person’s Berga chat is private and cannot be shared.',
  reparent: 'Berga is never nested under or above another conversation.',
  rename: 'Berga keeps its name.',
  instructions: 'Berga’s role is fixed by the server and has no editable instructions.',
  credentials: 'Berga coordinates without credentials or computers of its own.',
  full_access: 'Berga never runs in Full Access.',
  agent_access: 'Another agent cannot read, message or change Berga.',
  transcript: 'Berga’s history is kept by the server.',
}

export function bergaProtected(action: BergaProtectedAction): AppError {
  return new AppError(403, 'berga_protected', REASONS[action], { action })
}

/** Throws `berga_protected` when any of `sessionIds` is a BERGA conversation. */
export async function refuseBerga(
  action: BergaProtectedAction,
  ...sessionIds: (string | null | undefined)[]
): Promise<void> {
  for (const sessionId of sessionIds)
    if (await isBergaSession(sessionId)) throw bergaProtected(action)
}
