import { MEXERICA_ENGINE_ENABLED } from '../../src/mexerica/availability.ts'
import { bytes, excerptLimit, turnKey } from '../../src/mexerica/engine/consultations.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { readAIConsent } from '../auth/ai-consent.ts'
import { serverSupportsEngine } from '../main/mexerica/engine/platform.ts'

import { engineWindow } from './app-window.ts'

import type {
  Change,
  Consultation,
  Consultations,
  Scope,
  Turn,
} from '../../src/mexerica/engine/consultations'
import type { EngineCapabilities } from '../main/mexerica/engine/platform'
import type { IpcMainInvokeEvent } from 'electron'

const id = (value: unknown) =>
  typeof value === 'string' && /^[\w.:-]{1,200}$/u.test(value) && value !== '.' && value !== '..'
const turn = (row: Turn | null) => id(row?.sessionId) && id(row?.turnId)
const date = (value: string) => typeof value === 'string' && Number.isFinite(Date.parse(value))
const units = (value: number) => Number.isFinite(value) && value >= 0
const fields = new Set([
  'sessionId',
  'turnId',
  'status',
  'startedAt',
  'finishedAt',
  'reserved',
  'confirmed',
  'result',
])

function valid(row: Consultation) {
  return (
    turn(row) &&
    Object.keys(row).every((key) => fields.has(key)) &&
    ['running', 'completed', 'failed', 'stopped'].includes(row.status) &&
    date(row.startedAt) &&
    (row.finishedAt === undefined || date(row.finishedAt)) &&
    units(row.reserved) &&
    units(row.confirmed) &&
    (row.result === undefined ||
      (row.status === 'completed' &&
        typeof row.result === 'string' &&
        bytes(row.result) <= 512 &&
        !/[\u202a-\u202e\u2066-\u2069]/u.test(row.result)))
  )
}

async function authorized(event: IpcMainInvokeEvent, scope: Scope | null) {
  if (!MEXERICA_ENGINE_ENABLED || !engineWindow(event) || !id(scope?.teamId)) return null
  const account = await agentAccount()

  if (!account.userId || account.userId !== scope?.userId) return null
  const offer = await callJson<(EngineCapabilities & { engineConsultation?: unknown }) | null>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    5000,
    account,
  )

  stillCurrent(account)

  return offer?.engineConsultation === 1 && serverSupportsEngine(offer, process.platform)
    ? account
    : null
}

async function list(event: IpcMainInvokeEvent, scope: Scope): Promise<Consultations | null> {
  const account = await authorized(event, scope)

  if (!account) return null
  const data = await callJson<Consultations>(
    'GET',
    `/agent/bots/consultations?teamId=${encodeURIComponent(scope.teamId)}&version=1`,
    undefined,
    10000,
    account,
  )

  if (!Array.isArray(data.items) || !Array.isArray(data.eligible)) return null
  const items = new Map<string, Consultation>()
  const eligible = new Map<string, Turn>()

  for (const row of data.items) {
    if (!valid(row)) return null
    items.set(turnKey(row), row)
  }
  for (const row of data.eligible) {
    if (!turn(row) || Object.keys(row).length !== 2) return null
    if (!items.has(turnKey(row))) eligible.set(turnKey(row), row)
  }

  return { items: [...items.values()], eligible: [...eligible.values()] }
}

function validChange(value: unknown): value is Change {
  const input = value as Turn & { kind?: unknown; consent?: unknown; excerpt?: unknown }

  if (!turn(input)) return false
  if (input.kind === 'stop') return Object.keys(input).length === 3

  return (
    input.kind === 'start' &&
    Object.keys(input).length === 5 &&
    input.consent === true &&
    typeof input.excerpt === 'string' &&
    input.excerpt.length > 0 &&
    input.excerpt === input.excerpt.trim() &&
    bytes(input.excerpt) <= excerptLimit
  )
}

async function change(event: IpcMainInvokeEvent, scope: Scope, input: unknown) {
  if (!validChange(input)) return null
  const account = await authorized(event, scope)

  if (!account) return null
  const body = { teamId: scope.teamId, version: 1, turnId: input.turnId }
  const path = `/agent/bots/${encodeURIComponent(input.sessionId)}/consultation`

  if (input.kind === 'start') {
    if (!(await readAIConsent()).accepted) return null
    stillCurrent(account)
  }
  const { item } = await callJson<{ item: Consultation }>(
    'POST',
    input.kind === 'start' ? path : `${path}/stop`,
    input.kind === 'start' ? { ...body, excerpt: input.excerpt, consent: true } : body,
    15000,
    account,
  )

  return valid(item) && turnKey(item) === turnKey(input) ? item : null
}

export const consultationChannels = {
  'agent:consultations': (event: IpcMainInvokeEvent, scope: Scope) =>
    list(event, scope).catch(() => null),
  'agent:consultation': (event: IpcMainInvokeEvent, scope: Scope, input: unknown) =>
    change(event, scope, input).catch(() => null),
}
