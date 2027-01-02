// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Continue this local session on a team agent": one PUT that creates the
// conversation with the local log's turns already in it. The transcript endpoint
// only accepts a client-authored body while no conversation exists yet, so this
// is a one-shot import — every later turn belongs to the runtime.
import { createHash } from 'node:crypto'
import path from 'node:path'

import { readLocalSessionTranscript } from '../main/local-session-transcript.ts'
import { listLocalAgentSessions, validateLocalSessionSource } from '../main/local-sessions.ts'

import { agentAccount, callJson, teamQuery } from './http.ts'

import type { AgentProvider } from '../../src/types/runtime.ts'
import type { ImportedTranscript } from '../main/local-session-transcript.ts'
import type { LocalAgentSessionInfo } from '../main/local-sessions.ts'

export type LocalSessionImportResult = {
  sessionId: string
  title: string
  messageCount: number
  /** Turns the import caps left out of the front of the transcript. */
  dropped: number
  /** Side sessions imported under it, at any depth. */
  children: number
  /** Side sessions that could not be imported; what they started nests one level up. */
  failed: number
  /** Mexerica: it was imported before, so that conversation is reopened, never duplicated. */
  alreadyImported?: boolean
}

/**
 * Mexerica: the same local session always lands in the same conversation for one
 * account and team, so a second or interrupted import never duplicates the history.
 * The log's file name is its session's own id; a conversation of another
 * account or team gets another id, so nothing is merged across them.
 */
export function importedSessionId(
  userId: string,
  teamId: string,
  source: string,
  logPath: string,
): string {
  const hex = createHash('sha256')
    .update(['mexerica-local-import', userId, teamId, source, path.basename(logPath)].join('\0'))
    .digest('hex')

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${((parseInt(hex[16] ?? '0', 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}

export async function importLocalSession(args: {
  source: string
  /** The `id` of a session `listLocalAgentSessions` returned. */
  id: string
  teamId: string
  runtimeId: string
  agentRuntime: AgentProvider
  /** Also import the side sessions Claude Desktop started from it, nested under it. */
  withChildren?: boolean
}): Promise<LocalSessionImportResult> {
  const source = validateLocalSessionSource(args.source)
  // Never open a path the renderer names: re-list the sessions and import one of
  // those. The set main itself just enumerated is the whole allow-list, so there
  // is no path to canonicalize or contain.
  const sessions = new Map(
    (await listLocalAgentSessions(source)).map((entry) => [entry.id, entry] as const),
  )
  const session = sessions.get(args.id)

  if (!session) {
    throw new Error('That session is no longer one of this computer’s recent sessions.')
  }
  sessions.delete(session.id)
  const imported = await importOne(session, args)
  let children = 0
  let failed = 0
  // Parents first, so each child nests under a conversation that exists.
  const queue = args.withChildren
    ? (session.children ?? []).map((id) => ({ id, parentSessionId: imported.sessionId }))
    : []

  for (const next of queue) {
    const child = sessions.get(next.id)

    if (!child) continue
    sessions.delete(next.id)
    // The root already exists, so a failure here must not read as a failed import.
    const sessionId = await importChild(child, next.parentSessionId, args).catch(() => null)

    if (sessionId) children += 1
    else failed += 1
    queue.push(
      ...(child.children ?? []).map((id) => ({
        id,
        parentSessionId: sessionId ?? next.parentSessionId,
      })),
    )
  }

  return { ...imported, children, failed }
}

async function importChild(
  session: LocalAgentSessionInfo,
  parentSessionId: string,
  args: { teamId: string; runtimeId: string; agentRuntime: AgentProvider },
): Promise<string> {
  const { sessionId } = await importOne(session, args)

  await callJson(
    'PUT',
    `/agent/conversations/${encodeURIComponent(sessionId)}/parent${teamQuery(args.teamId)}`,
    { parentSessionId },
  )

  return sessionId
}

async function importOne(
  session: LocalAgentSessionInfo,
  args: { teamId: string; runtimeId: string; agentRuntime: AgentProvider },
): Promise<Omit<LocalSessionImportResult, 'children' | 'failed'>> {
  const transcript: ImportedTranscript = await readLocalSessionTranscript(
    session.source,
    session.path,
  )

  if (transcript.messages.length === 0) {
    throw new Error('This session has no messages to import.')
  }
  const account = await agentAccount()
  const sessionId = importedSessionId(
    account.userId ?? '',
    args.teamId,
    session.source,
    session.path,
  )
  // A skip means the conversation already exists and the server keeps its history.
  const stored = await callJson<{ ok: boolean; skipped?: string; messageCount?: number }>(
    'PUT',
    `/agent/conversations/${encodeURIComponent(sessionId)}/transcript${teamQuery(args.teamId)}`,
    {
      title: transcript.title,
      agentRuntime: args.agentRuntime,
      runtimeId: args.runtimeId,
      messages: transcript.messages,
      import: true,
    },
  )

  if (stored?.skipped)
    return {
      sessionId,
      title: transcript.title,
      messageCount: stored.messageCount ?? transcript.messages.length,
      dropped: 0,
      alreadyImported: true,
    }

  return {
    sessionId,
    title: transcript.title,
    messageCount: transcript.messages.length,
    dropped: transcript.dropped,
  }
}
