import { requestDisplayStatus, requestPaused } from '../tower-model.ts'

import type { BergaRequest, TowerPage, TowerStatus } from '../contract.ts'
import type { TowerRow } from '../tower-model.ts'

export const SECTIONS = ['waiting', 'progress', 'stopped', 'ready'] as const
export type Section = (typeof SECTIONS)[number]

export type Entry = { key: string; at: string } & (
  { row: TowerRow; request?: undefined } | { request: BergaRequest; row?: undefined }
)

const SECTION_OF: Record<TowerStatus, Section> = {
  attention: 'waiting',
  working: 'progress',
  waiting: 'progress',
  blocked: 'stopped',
  failed: 'stopped',
  unknown: 'stopped',
  ready: 'ready',
  done: 'ready',
}

/** A request carries no update time: the last outcome its steps reported, else when it began. */
const requestTime = (request: BergaRequest) =>
  request.steps.reduce(
    (latest, step) => (step.outcome && step.outcome.at > latest ? step.outcome.at : latest),
    request.createdAt,
  )

const isToday = (iso: string, now: Date) => new Date(iso).toDateString() === now.toDateString()

/** The column's sections, top to bottom, newest first; work finished before today is left out. */
export function towerSections(
  rows: readonly TowerRow[],
  requests: readonly BergaRequest[],
  now = new Date(),
): Record<Section, Entry[]> {
  const sections: Record<Section, Entry[]> = { waiting: [], progress: [], stopped: [], ready: [] }
  const add = (section: Section, entry: Entry) => {
    if (section !== 'ready' || isToday(entry.at, now)) sections[section].push(entry)
  }

  for (const row of rows) add(SECTION_OF[row.live], { key: row.sessionId, at: row.updatedAt, row })
  for (const request of requests)
    add(requestPaused(request) ? 'stopped' : SECTION_OF[requestDisplayStatus(request)], {
      key: `request:${request.id}`,
      at: requestTime(request),
      request,
    })
  for (const entries of Object.values(sections)) entries.sort((a, b) => b.at.localeCompare(a.at))

  return sections
}

/** What waits for the person's answer: the column's first section and Berga's proposals. */
export function waitingOf(rows: readonly TowerRow[], page: TowerPage | undefined) {
  const entries = page ? towerSections(rows, page.requests).waiting : []
  const proposals = page?.proposals ?? []

  return { entries, proposals, count: entries.length + proposals.length }
}
