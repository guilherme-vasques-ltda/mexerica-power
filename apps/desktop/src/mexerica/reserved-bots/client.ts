import { offer } from '../whatsapp/client.ts'
import { ID, record } from '../whatsapp/contract.ts'

import type { WhatsappRequest } from '../whatsapp/client.ts'

/**
 * Reserved Bots (MEP-1574). A server announces them as `reservedBots: 1` on
 * /mexerica-reserved/capabilities; without it, or on any failure, nothing shows.
 */
const PATH = '/mexerica-reserved'

export type OIncognitoPlan = {
  name: string
  reserved: true
  instructions: string
  permissions: 'auto-mode'
}

export type OIncognitoPreview = { plan: OIncognitoPlan; exists: boolean; sessionId: string | null }

export type ReservedArchived = { sessionId: string; title: string; archivedAt: string }

export type Provisioned = { sessionId: string; created: boolean }

export type ReservedRequest = WhatsappRequest

const text = (value: unknown, max = 4000) => {
  if (typeof value !== 'string' || !value || value.length > max) throw new Error('Invalid reply')

  return value
}

const id = (value: unknown) => {
  const found = text(value, 64)

  if (!ID.test(found)) throw new Error('Invalid reply')

  return found
}

export function parseReservedOffer(value: unknown): boolean {
  return record(value).reservedBots === 1
}

export function parsePreview(value: unknown): OIncognitoPreview {
  const body = record(value)
  const plan = record(body.plan)

  if (plan.reserved !== true || plan.permissions !== 'auto-mode') throw new Error('Invalid reply')

  return {
    plan: {
      name: text(plan.name, 80),
      reserved: true,
      instructions: text(plan.instructions),
      permissions: 'auto-mode',
    },
    exists: body.exists === true,
    sessionId: body.sessionId === null || body.sessionId === undefined ? null : id(body.sessionId),
  }
}

export function parseProvisioned(value: unknown): Provisioned {
  const body = record(value)

  return { sessionId: id(body.sessionId), created: body.created === true }
}

export function parseArchived(value: unknown): ReservedArchived[] {
  const bots = record(value).bots

  if (!Array.isArray(bots)) throw new Error('Invalid reply')

  return bots.map((item) => {
    const row = record(item)

    return {
      sessionId: id(row.sessionId),
      title: text(row.title, 200),
      archivedAt: typeof row.archivedAt === 'string' ? row.archivedAt : '',
    }
  })
}

const team = (teamId: string) => {
  if (!ID.test(teamId)) throw new Error('Invalid team')

  return `teamId=${encodeURIComponent(teamId)}`
}

export async function readReservedOffer(request: ReservedRequest) {
  return parseReservedOffer(await offer(request, `${PATH}/capabilities`))
}

/** Only the owner, here and nowhere else, turns the mode on or off; releasing needs the confirmation. */
export async function setReserved(
  request: ReservedRequest,
  teamId: string,
  botId: string,
  change: { reserved: true } | { reserved: false; confirmRelease: true },
) {
  if (!ID.test(botId)) throw new Error('Invalid bot')
  const body = record(await request('PUT', `${PATH}/bots/${botId}?${team(teamId)}`, change))

  return { reserved: body.reserved === true }
}

/** Null when the server answers 404: an older one, the mode off, or a Bot that is not the caller's own. */
export async function readReserved(request: ReservedRequest, teamId: string, botId: string) {
  if (!ID.test(botId)) throw new Error('Invalid bot')
  try {
    return record(await request('GET', `${PATH}/bots/${botId}?${team(teamId)}`)).reserved === true
  } catch (error) {
    if ((error as { status?: unknown } | null)?.status === 404) return null
    throw error
  }
}

export async function readReservedArchived(request: ReservedRequest, teamId: string) {
  return parseArchived(await request('GET', `${PATH}/archived?${team(teamId)}`))
}

export async function previewOIncognito(request: ReservedRequest, teamId: string, locale: string) {
  return parsePreview(
    await request('POST', `${PATH}/oincognito/preview?${team(teamId)}`, { locale }),
  )
}

export async function createOIncognito(request: ReservedRequest, teamId: string, locale: string) {
  return parseProvisioned(await request('POST', `${PATH}/oincognito?${team(teamId)}`, { locale }))
}
