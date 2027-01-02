import { useQuery } from '@tanstack/react-query'

import { NOW, queryClient } from '../../lib/query/client'

import { capabilityPollMs } from '../capability-pace'
import { newOpId } from './saver'

import type {
  Note,
  NotesCommand,
  NotesOperation,
  NotesRequest,
  NotesScope,
  NoteSummary,
} from './contract'

/** A refusal from the server or the bridge; `status` 0 means no answer arrived. */
export class NotesError extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, code?: string) {
    super(code ?? `notes request failed (${String(status)})`)
    this.name = 'NotesError'
    this.status = status
    this.code = code
  }
}

export function notesScope(teamId: string, userId: string): NotesScope {
  return { teamId, userId, server: window.api?.apiUrlSync?.() ?? '' }
}

/**
 * Writing is allowed only while this window's last checks of access and of the list for this
 * server, team and person both succeeded. Offline, refused or not yet checked, a write stops here
 * without reaching the server; it goes through again once a check succeeds.
 */
export function writable(scope: NotesScope): boolean {
  const access = queryClient.getQueryState(notesKeys.capability(scope))
  const data = queryClient.getQueryState(notesKeys.list(scope))

  return access?.status === 'success' && access.data != null && data?.status === 'success'
}

/**
 * When this window's last checks are not both green (a refetch still out, a page opened
 * again, a session renewed), ask the server again before refusing. A refusal or an
 * unanswered check still stops the write here.
 */
async function confirmWritable(scope: NotesScope): Promise<boolean> {
  if (writable(scope)) return true
  try {
    const access = await queryClient.fetchQuery({ ...notesCapabilityQuery(scope), ...NOW })

    if (access == null) return false
    await queryClient.fetchQuery({ ...notesListQuery(scope), ...NOW })
  } catch {
    return false
  }

  return writable(scope)
}

export async function notesCall(scope: NotesScope, request: NotesRequest): Promise<unknown> {
  if (request.kind === 'apply' && !(await confirmWritable(scope)))
    throw new NotesError(423, 'personal_notes_blocked')
  if (!scope.server || !scope.userId || !scope.teamId || !window.api?.mexericaPersonalNotes)
    throw new NotesError(404)
  let reply

  try {
    reply = await window.api.mexericaPersonalNotes(scope, request)
  } catch {
    throw new NotesError(0)
  }
  if (!reply.ok) throw new NotesError(reply.status, reply.code)

  return reply.value
}

export const denied = (error: unknown) =>
  error instanceof NotesError && error.status >= 401 && error.status <= 404
export const transient = (error: unknown) =>
  !(error instanceof NotesError) ||
  error.status === 0 ||
  error.status === 408 ||
  error.status === 429 ||
  error.status >= 500

/** Every read is keyed by server, team and person, so an answer never lands on another owner. */
export const notesKeys = {
  all: ({ server, teamId, userId }: NotesScope) =>
    ['mexerica-personal-notes', server, teamId, userId] as const,
  capability: (scope: NotesScope) => [...notesKeys.all(scope), 'capability'] as const,
  list: (scope: NotesScope) => [...notesKeys.all(scope), 'list'] as const,
  search: (scope: NotesScope, query: string) => [...notesKeys.all(scope), 'search', query] as const,
  note: (scope: NotesScope, id: string) => [...notesKeys.all(scope), 'note', id] as const,
}

/**
 * `extras`: the server keeps color, pin and archive; an older one would refuse them.
 * `summary`: it can turn a recording into summary, decisions and next steps.
 */
export function capability(
  value: unknown,
): { teamName?: string; extras: boolean; summary: boolean } | null {
  if (!value || typeof value !== 'object') return null
  const flags = value as {
    personalNotes?: unknown
    version?: unknown
    teamName?: unknown
    noteExtras?: unknown
    meetingSummary?: unknown
  }

  if (flags.personalNotes !== true || flags.version !== 1) return null

  return {
    teamName: typeof flags.teamName === 'string' ? flags.teamName : undefined,
    extras: typeof flags.noteExtras === 'number' && flags.noteExtras >= 1,
    summary: typeof flags.meetingSummary === 'number' && flags.meetingSummary >= 1,
  }
}

const summaries = (value: unknown) => {
  const notes = (value as { notes?: unknown } | null)?.notes

  if (!Array.isArray(notes)) throw new NotesError(0)

  return notes as NoteSummary[]
}

export const notesCapabilityQuery = (scope: NotesScope) => ({
  queryKey: notesKeys.capability(scope),
  queryFn: async () => {
    try {
      return capability(await notesCall(scope, { kind: 'capability' }))
    } catch (error) {
      if (error instanceof NotesError && error.status >= 401 && error.status <= 404) return null
      throw error
    }
  },
  enabled: Boolean(scope.server && scope.teamId && scope.userId),
  staleTime: 0,
  gcTime: 0,
  refetchInterval: capabilityPollMs,
  retry: false,
})

export function usePersonalNotesEnabled(teamId: string, userId: string): boolean {
  return useQuery(notesCapabilityQuery(notesScope(teamId, userId)), queryClient).data != null
}

/** An older server has no answer, and then nothing is said. */
export const summaryComputerQuery = (scope: NotesScope) => ({
  queryKey: [...notesKeys.all(scope), 'summary-computer'] as const,
  queryFn: async () => {
    const reply = await notesCall(scope, { kind: 'summary-computer' })

    return (reply as { sharedComputer?: unknown } | null)?.sharedComputer === true
  },
  retry: false,
})

export const notesListQuery = (scope: NotesScope) => ({
  queryKey: notesKeys.list(scope),
  queryFn: async () => summaries(await notesCall(scope, { kind: 'list' })),
  gcTime: 0,
  refetchInterval: 30_000,
})

export const notesSearchQuery = (scope: NotesScope, query: string) => ({
  queryKey: notesKeys.search(scope, query),
  queryFn: async () => summaries(await notesCall(scope, { kind: 'search', query })),
  enabled: query.length > 0,
  gcTime: 0,
})

export const noteQuery = (scope: NotesScope, id: string) => ({
  queryKey: notesKeys.note(scope, id),
  queryFn: async () => (await notesCall(scope, { kind: 'read', id })) as Note,
  gcTime: 0,
  staleTime: Infinity,
  refetchOnWindowFocus: false,
})

export function newOperation(command: NotesCommand): NotesOperation {
  return { ...command, opId: newOpId() }
}
