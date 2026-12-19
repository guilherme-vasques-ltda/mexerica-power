// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import { appWindow } from './app-window.ts'

import type { IpcMainInvokeEvent } from 'electron'

const ID_PATTERN = /^[\w:-][\w.:-]{0,127}$/u
const DRAFT_ID_PATTERN = /^[0-9a-f-]{8,64}$/iu
const DIGEST_PATTERN = /^[a-f0-9]{64}$/u

const TRACKS = ['workflow', 'domain'] as const
const TARGETS = ['skill', 'bot_instructions', 'keep_base'] as const
const STATUSES = ['pending', 'approved', 'rejected', 'kept_base'] as const
const SECURITY_STATUSES = ['pass', 'blocked', 'review', 'incomplete'] as const
const DIFF_KINDS = new Set(['context', 'add', 'remove'])

export type ImproveScope = { teamId: string; userId: string; sessionId: string }

export type ImproveDraftOp =
  | { kind: 'list' }
  | { kind: 'get'; id: string }
  | {
      kind: 'create'
      track: (typeof TRACKS)[number]
      target: (typeof TARGETS)[number]
      title: string
      rationale: string
      evidence: string
      currentText: string
      proposedText: string
    }
  | {
      kind: 'decide'
      id: string
      decision: 'approve' | 'reject'
      revision: number
      contentDigest: string
    }

export type ImproveDraftArgs = [scope: ImproveScope, op: ImproveDraftOp]

const NETWORK_FRAGMENTS = [
  'fetch failed',
  'backend request failed',
  'failed to fetch',
  'enotfound',
  'econnrefused',
  'econnreset',
  'etimedout',
  'eai_again',
  'net::err_',
  'aborted due to timeout',
  'timed out',
  'timeout error',
  'socket disconnected',
  'socket hang up',
]

function isTransientNetworkError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase()

  return NETWORK_FRAGMENTS.some((fragment) => message.includes(fragment))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isOneOf(list: readonly string[], value: unknown): boolean {
  return typeof value === 'string' && list.includes(value)
}

function isValidDiff(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.truncated === 'boolean' &&
    Array.isArray(value.lines) &&
    value.lines.every(
      (line) =>
        isRecord(line) && DIFF_KINDS.has(String(line.kind)) && typeof line.text === 'string',
    )
  )
}

function isValidStats(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.beforeChars === 'number' &&
    typeof value.afterChars === 'number' &&
    typeof value.charDelta === 'number' &&
    typeof value.addedLines === 'number' &&
    typeof value.removedLines === 'number' &&
    typeof value.bloatWarning === 'boolean'
  )
}

function isValidDraftStrings(value: Record<string, unknown>): boolean {
  return (
    typeof value.id === 'string' &&
    Boolean(value.id) &&
    typeof value.sourceSessionId === 'string' &&
    typeof value.title === 'string' &&
    typeof value.rationale === 'string' &&
    typeof value.evidence === 'string' &&
    typeof value.currentText === 'string' &&
    typeof value.proposedText === 'string' &&
    typeof value.contentDigest === 'string' &&
    typeof value.createdAt === 'string'
  )
}

function isValidDraft(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !isValidDraftStrings(value)) return false

  return (
    typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 1 &&
    isOneOf(TRACKS, value.track) &&
    isOneOf(TARGETS, value.target) &&
    isOneOf(STATUSES, value.status) &&
    isValidDiff(value.diff) &&
    isValidStats(value.stats) &&
    typeof value.bloatWarning === 'boolean' &&
    typeof value.recommendSkill === 'boolean' &&
    isOneOf(SECURITY_STATUSES, value.securityStatus) &&
    (value.securityReason === null || typeof value.securityReason === 'string') &&
    Array.isArray(value.advisories) &&
    value.advisories.every((item) => typeof item === 'string') &&
    (value.decidedAt === null || typeof value.decidedAt === 'string')
  )
}

function readEnvelope(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value) || value.version !== 1) return null

  return isValidDraft(value.draft) ? value.draft : null
}

function readList(value: unknown): Record<string, unknown>[] | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.drafts)) return null

  return value.drafts.every(isValidDraft) ? value.drafts : null
}

function segment(id: string): string {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new Error('Invalid identifier')

  return encodeURIComponent(id)
}

function draftSegment(id: string): string {
  if (typeof id !== 'string' || !DRAFT_ID_PATTERN.test(id)) throw new Error('Invalid draft id')

  return encodeURIComponent(id)
}

function isReadOp(op: ImproveDraftOp): boolean {
  return op.kind === 'list' || op.kind === 'get'
}

async function dispatchImproveOp(
  base: string,
  sessionId: string,
  op: ImproveDraftOp,
  account: Awaited<ReturnType<typeof agentAccount>>,
) {
  switch (op.kind) {
    case 'list': {
      const query = `sourceSessionId=${segment(sessionId)}`

      return readList(await callJson('GET', `${base}?${query}`, undefined, 15_000, account))
    }
    case 'get':
      return readEnvelope(
        await callJson('GET', `${base}/${draftSegment(op.id)}`, undefined, 15_000, account),
      )
    case 'create': {
      const { kind: _kind, ...fields } = op

      return readEnvelope(
        await callJson('POST', base, { sourceSessionId: sessionId, ...fields }, 15_000, account),
      )
    }
    case 'decide': {
      if (
        !Number.isSafeInteger(op.revision) ||
        op.revision < 1 ||
        !DIGEST_PATTERN.test(op.contentDigest)
      ) {
        throw new Error('Invalid draft decision metadata')
      }
      const { id, decision, revision, contentDigest } = op

      return readEnvelope(
        await callJson(
          'POST',
          `${base}/${draftSegment(id)}/decide`,
          { decision, revision, contentDigest },
          15_000,
          account,
        ),
      )
    }
    default:
      throw new Error('Unsupported improvement draft operation')
  }
}

function mapImproveError(op: ImproveDraftOp, error: unknown) {
  const reading = isReadOp(op)

  if (error instanceof AtlasHttpError) {
    const { status, code } = error

    if (status === 409) return code === 'security_blocked' ? 'security_blocked' : 'conflict'
    if (reading && status === 404) return null
    if (status === 401 || status === 403 || status === 404) return 'unavailable'
    if (reading && (status === 408 || status === 429 || status >= 500)) return 'retry'
  } else if (reading && isTransientNetworkError(error)) {
    return 'retry'
  }
  throw error
}

export async function requestImproveDraft(
  { userId, teamId, sessionId }: ImproveScope,
  op: ImproveDraftOp,
) {
  const account = await agentAccount()

  if (!userId || account.userId !== userId) throw new Error('Account changed')
  const base = `/teams/${segment(teamId)}/mexerica-improve-drafts`

  segment(sessionId)
  try {
    return await dispatchImproveOp(base, sessionId, op, account)
  } catch (error) {
    return mapImproveError(op, error)
  }
}

export const improveDraftChannels = {
  'agent:mexericaImproveDraft': async (event: IpcMainInvokeEvent, ...args: ImproveDraftArgs) =>
    appWindow(event) ? requestImproveDraft(...args) : 'unavailable',
}
