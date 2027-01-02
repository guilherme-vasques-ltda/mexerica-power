import { list, MONTH, num, record, str } from './parse.ts'

export type KeySource = 'ours' | 'own'

export type MeteringService = {
  service: string
  keySource: KeySource
  events: number
  failed: number
  people: number
  units: Record<string, number>
  costUsd: number
  unpriced: number
}

export type CostRow = { id: string; name: string | null; events: number; costUsd: number }

/** The usage record's month: per service and key, per day, and who, which team and Bot. */
export type MeteringReport = {
  month: string
  months: string[]
  totals: { events: number; costUsd: number; ownKeyEvents: number }
  services: MeteringService[]
  days: { day: string; events: number; costUsd: number }[]
  payers: CostRow[]
  teams: CostRow[]
  bots: CostRow[]
}

const costRows = (value: unknown): CostRow[] =>
  list(value)
    .map(record)
    .filter((row) => typeof row.id === 'string' && row.id !== '')
    .map((row) => ({
      id: str(row.id),
      name: typeof row.name === 'string' ? row.name : null,
      events: num(row.events),
      costUsd: num(row.costUsd),
    }))

export function parseMetering(value: unknown): MeteringReport {
  const body = record(value)
  const totals = record(body.totals)

  return {
    month: str(body.month),
    months: list(body.months).filter((m): m is string => typeof m === 'string' && MONTH.test(m)),
    totals: {
      events: num(totals.events),
      costUsd: num(totals.costUsd),
      ownKeyEvents: num(totals.ownKeyEvents),
    },
    services: list(body.services)
      .map(record)
      .filter((row) => typeof row.service === 'string')
      .map((row) => ({
        service: str(row.service),
        keySource: row.keySource === 'own' ? ('own' as const) : ('ours' as const),
        events: num(row.events),
        failed: num(row.failed),
        people: num(row.people),
        units: Object.fromEntries(
          Object.entries(record(row.units)).map(([unit, count]) => [unit, num(count)]),
        ),
        costUsd: num(row.costUsd),
        unpriced: num(row.unpriced),
      })),
    days: list(body.days)
      .map(record)
      .filter((row) => typeof row.day === 'string')
      .map((row) => ({ day: str(row.day), events: num(row.events), costUsd: num(row.costUsd) })),
    payers: costRows(body.payers),
    teams: costRows(body.teams),
    bots: costRows(body.bots),
  }
}
