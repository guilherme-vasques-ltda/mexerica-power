// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isNetworkError } from '../../src/api/errors.ts'
import {
  readImproveDraftEnvelope,
  readImproveDraftList,
} from '../../src/mexerica/improve-draft/contract.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import { appWindow } from './app-window.ts'

import type {
  ImproveDraftOp,
  ImproveDraftRequest,
} from '../../src/mexerica/improve-draft/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

const ID_PATTERN = /^[\w:-][\w.:-]{0,127}$/u
const DRAFT_ID_PATTERN = /^[0-9a-f-]{8,64}$/iu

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
  if (op.kind === 'list') {
    const query = `sourceSessionId=${segment(sessionId)}`
    const data = await callJson('GET', `${base}?${query}`, undefined, 15_000, account)

    return readImproveDraftList(data)
  }
  if (op.kind === 'get') {
    const data = await callJson('GET', `${base}/${draftSegment(op.id)}`, undefined, 15_000, account)

    return readImproveDraftEnvelope(data)
  }
  if (op.kind === 'create') {
    const { kind: _kind, ...fields } = op
    const data = await callJson(
      'POST',
      base,
      { sourceSessionId: sessionId, ...fields },
      15_000,
      account,
    )

    return readImproveDraftEnvelope(data)
  }
  const { id, decision, revision, contentDigest } = op
  const data = await callJson(
    'POST',
    `${base}/${draftSegment(id)}/decide`,
    { decision, revision, contentDigest },
    15_000,
    account,
  )

  return readImproveDraftEnvelope(data)
}

function mapImproveError(op: ImproveDraftOp, error: unknown) {
  const reading = isReadOp(op)

  if (error instanceof AtlasHttpError) {
    const { status, code } = error

    if (status === 409) return code === 'security_blocked' ? 'security_blocked' : 'conflict'
    if (reading && status === 404) return null
    if (status === 401 || status === 403 || status === 404) return 'unavailable'
    if (reading && (status === 408 || status === 429 || status >= 500)) return 'retry'
  } else if (reading && isNetworkError(error)) {
    return 'retry'
  }
  throw error
}

export const requestImproveDraft: ImproveDraftRequest = async (
  { userId, teamId, sessionId },
  op,
) => {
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
  'agent:mexericaImproveDraft': async (
    event: IpcMainInvokeEvent,
    ...args: Parameters<ImproveDraftRequest>
  ) => (appWindow(event) ? requestImproveDraft(...args) : 'unavailable'),
}
