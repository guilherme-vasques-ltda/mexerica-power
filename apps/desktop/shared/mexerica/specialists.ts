import { DISK_AREAS } from './disk-space.ts'

import type { DiskAreaId, DiskItem, DiskParts, DiskReport } from './disk-space.ts'

/**
 * Specialists: Bots in no list, called when needed. A server announces the Maintenance Bot as
 * `maintenance: 1` on /mexerica-specialists/capabilities; without it, nothing shows.
 */
const PATH = '/mexerica-specialists'
const ID = /^[\w-]{1,64}$/u

/** A signed-in JSON request to the server; it throws on any refusal or lost connection. */
type Request = (method: string, path: string, body?: unknown) => Promise<unknown>

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export type MaintenanceRun = {
  id: string
  askedBy: 'person' | 'berga'
  device: { id: string; label: string }
  report: DiskReport
  at: string
}

export type Maintenance = { on: boolean; runs: MaintenanceRun[] }

const invalid = () => new Error('Invalid reply')

const number = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw invalid()

  return value
}

const text = (value: unknown) => {
  if (typeof value !== 'string' || !value || value.length > 300) throw invalid()

  return value
}

const isArea = (value: unknown): value is DiskAreaId =>
  typeof value === 'string' && Object.hasOwn(DISK_AREAS, value)

const list = (value: unknown) => {
  if (!Array.isArray(value)) throw invalid()

  return value as unknown[]
}

function parts(value: unknown): DiskParts {
  const { total, idle, outside, unsent, unsure } = record(value)

  return {
    total: number(total),
    idle: number(idle),
    ...(outside === undefined ? {} : { outside: number(outside) }),
    ...(unsent === undefined ? {} : { unsent: number(unsent) }),
    ...(unsure === undefined ? {} : { unsure: number(unsure) }),
  }
}

/** An area a newer server knows and this app does not is left out. */
function items(value: unknown): DiskItem[] {
  return list(value).flatMap((each) => {
    const { id, verdict, bytes, idleDays, partial, parts: inside } = record(each)

    if (!isArea(id)) return []

    return [
      {
        id,
        verdict: verdict === 'again' || verdict === 'recent' ? verdict : 'ask',
        bytes: number(bytes),
        idleDays: number(idleDays),
        partial: partial === true,
        ...(inside === undefined ? {} : { parts: parts(inside) }),
      },
    ]
  })
}

export function parseRun(value: unknown): MaintenanceRun {
  const body = record(value)
  const device = record(body.device)
  const report = record(body.report)
  const at = text(body.at)

  if (Number.isNaN(Date.parse(at))) throw invalid()

  return {
    id: text(body.id),
    askedBy: body.askedBy === 'berga' ? 'berga' : 'person',
    device: { id: text(device.id), label: text(device.label) },
    report: {
      scan: number(report.scan),
      measured: number(report.measured),
      places: number(report.places),
      freeBytes: number(report.freeBytes),
      totalBytes: number(report.totalBytes),
      items: items(report.items),
      unread: list(report.unread).filter(isArea),
    },
    at,
  }
}

export function parseMaintenance(value: unknown): Maintenance {
  const body = record(value)

  return { on: body.on === true, runs: list(body.runs).map(parseRun) }
}

const at = (path: string, teamId: string) => {
  if (!ID.test(teamId)) throw new Error('Invalid team')

  return `${PATH}${path}?teamId=${encodeURIComponent(teamId)}`
}

export const readMaintenanceOffer = async (request: Request) =>
  record(await request('GET', `${PATH}/capabilities`).catch(() => null)).maintenance === 1

export const readMaintenance = async (request: Request, teamId: string) =>
  parseMaintenance(await request('GET', at('/maintenance', teamId)))

export const setMaintenance = async (request: Request, teamId: string, on: boolean) =>
  record(await request('PUT', at('/maintenance', teamId), { on: on })).on === true

/** One step: what the Mac measured so far. Pass the report's `scan` to go on with it. */
export const analyzeSpace = async (
  request: Request,
  teamId: string,
  deviceId: string,
  scan?: number,
) =>
  parseRun(
    await request('POST', at('/maintenance/analyses', teamId), {
      deviceId,
      ...(scan === undefined ? {} : { scan }),
    }),
  )
