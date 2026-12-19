import { list, num, record, str } from './parse.ts'

export type FinopsSummary = {
  totals: { costUsd: number; totalTokens: number; hasUnpricedModel: boolean }
  providers: { provider: string; costUsd: number; totalTokens: number; modelIds: string[] }[]
  teams: { name: string; costUsd: number; totalTokens: number; userCount: number }[]
}

/** Only the totals and team names: the FinOps answer also names people, which the panel leaves out. */
export function parseFinops(value: unknown): FinopsSummary {
  const body = record(value)
  const totals = record(body.totals)

  return {
    totals: {
      costUsd: num(totals.costUsd),
      totalTokens: num(totals.totalTokens),
      hasUnpricedModel: totals.hasUnpricedModel === true,
    },
    providers: list(body.providers)
      .map(record)
      .map((row) => ({
        provider: str(row.provider),
        costUsd: num(row.costUsd),
        totalTokens: num(row.totalTokens),
        modelIds: list(row.modelIds).filter((m): m is string => typeof m === 'string'),
      })),
    teams: list(body.teams)
      .map(record)
      .map((row) => ({
        name: str(row.name),
        costUsd: num(row.costUsd),
        totalTokens: num(row.totalTokens),
        userCount: num(row.userCount),
      })),
  }
}
