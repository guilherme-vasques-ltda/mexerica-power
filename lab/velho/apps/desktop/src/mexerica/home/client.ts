import { parseSnapshot, SectionsConflict } from './sectionsIo.ts'
import { parseStatusSummary } from './statusSummary.ts'

import type { HomeOperation } from './contract.ts'
import type { BotSection, BotSectionsSnapshot } from './sections.ts'
import type { TeamStatusSummary } from './statusSummary.ts'

/** A refused request, with the HTTP status the server answered (0 when none). */
export class HomeError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'HomeError'
    this.status = status
  }
}

async function request(teamId: string, op: HomeOperation): Promise<unknown> {
  const response = await window.api.mexericaHome(teamId, op)

  if (!response.ok) throw new HomeError(response.message, response.status)

  return response.value
}

/** One home operation for the other parts of the home (Loops); throws `HomeError`. */
export const askHome = request

/**
 * What this server announces. An old one answers 404 and any failure reads as nothing, so the app
 * shows the Bots list as before.
 */
export async function homeSupportsSections(teamId: string): Promise<boolean> {
  try {
    const value = (await request(teamId, { kind: 'capabilities' })) as {
      botSections?: unknown
    } | null

    return value?.botSections === 1
  } catch (error) {
    if (error instanceof HomeError && error.status === 404) return false
    throw error
  }
}

function snapshot(value: unknown): BotSectionsSnapshot {
  const parsed = parseSnapshot(value)

  if (!parsed) throw new HomeError('Unexpected Sessions answer', 0)

  return parsed
}

/** The team's status facts; null when this server is too old to answer, or the answer is unreadable. */
export async function readStatusSummary(teamId: string): Promise<TeamStatusSummary | null> {
  try {
    return parseStatusSummary(await request(teamId, { kind: 'statusSummary' }))
  } catch (error) {
    // An old server (404) or a refusal (403, access lost): nothing to show, and the last
    // answer is replaced so a count read before the refusal is not kept.
    if (error instanceof HomeError && (error.status === 404 || error.status === 403)) return null
    throw error
  }
}

export async function readSections(teamId: string): Promise<BotSectionsSnapshot> {
  return snapshot(await request(teamId, { kind: 'sections' }))
}

/** Throws `SectionsConflict` when another device saved first (409). */
export async function writeSections(
  teamId: string,
  expectedRevision: number,
  sections: BotSection[],
): Promise<BotSectionsSnapshot> {
  try {
    return snapshot(await request(teamId, { kind: 'saveSections', expectedRevision, sections }))
  } catch (error) {
    if (error instanceof HomeError && error.status === 409) throw new SectionsConflict()
    throw error
  }
}
