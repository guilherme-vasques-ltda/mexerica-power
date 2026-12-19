import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import { appWindow } from './app-window.ts'

import type { IpcMainInvokeEvent } from 'electron'

type BlindPickAccountScope = { teamId: string; userId: string }
type BlindPickOp =
  | { kind: 'list'; sourceSessionId?: string; limit?: number }
  | { kind: 'get'; id: string }
  | { kind: 'create'; input: unknown }
  | { kind: 'pick'; id: string; input: unknown }
type BlindPickResponse =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string; message: string }
export type BlindPickArgs = [scope: BlindPickAccountScope, op: BlindPickOp]
type BlindPickRequest = (...args: BlindPickArgs) => Promise<BlindPickResponse>

const safeSegment = (id: string, pattern: RegExp, label: string) => {
  if (typeof id !== 'string' || !pattern.test(id)) throw new Error(`Invalid ${label}`)

  return encodeURIComponent(id)
}

const TEAM_ID = /^[\w:-][\w.:-]{0,127}$/u
const PICK_ID = /^[\w-]{1,64}$/u

function routeFor(
  teamId: string,
  op: BlindPickOp,
): { method: 'GET' | 'POST'; path: string; body?: unknown } {
  const base = `/teams/${safeSegment(teamId, TEAM_ID, 'team')}/mexerica-blind-picks`

  switch (op.kind) {
    case 'list': {
      const params = new URLSearchParams()

      if (op.sourceSessionId) {
        safeSegment(op.sourceSessionId, TEAM_ID, 'session')
        params.set('sourceSessionId', op.sourceSessionId)
      }
      if (op.limit !== undefined) params.set('limit', String(op.limit))
      const qs = params.toString()

      return { method: 'GET', path: qs ? `${base}?${qs}` : base }
    }
    case 'get':
      return { method: 'GET', path: `${base}/${safeSegment(op.id, PICK_ID, 'comparison')}` }
    case 'create':
      return { method: 'POST', path: base, body: op.input }
    case 'pick':
      return {
        method: 'POST',
        path: `${base}/${safeSegment(op.id, PICK_ID, 'comparison')}/pick`,
        body: op.input,
      }
  }
}

export const requestBlindPick: BlindPickRequest = async ({ teamId, userId }, op) => {
  try {
    const account = await agentAccount()

    if (!userId || account.userId !== userId) {
      return { ok: false, status: 401, code: 'account_changed', message: 'Account changed' }
    }
    const { method, path, body } = routeFor(teamId, op)
    const value = await callJson(method, path, body, 15_000, account)

    return { ok: true, value }
  } catch (error) {
    if (error instanceof AtlasHttpError) {
      return { ok: false, status: error.status, code: error.code, message: error.message }
    }
    const message = error instanceof Error ? error.message : 'Request failed'

    return { ok: false, status: 0, message }
  }
}

export const blindPickChannels = {
  'agent:mexericaBlindPick': async (
    event: IpcMainInvokeEvent,
    ...args: Parameters<BlindPickRequest>
  ) =>
    appWindow(event)
      ? requestBlindPick(...args)
      : { ok: false as const, status: 403, code: 'forbidden', message: 'Window not authorized' },
}
