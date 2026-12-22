export type SavedRecord = {
  id: string
  bot: string
  dataset: string
  label: string
  source: string
  purpose: string
  date: string
  updated: number
  value: number
  unit: string
}

export type Usage = {
  id: string
  name: string
  dataset: string
  bot: string
  main: number | null
  auxiliary: number | null
  reusable: number | null
  updated: number | null
  measured: number
}

export function summarize(items: Usage[]) {
  const unique = new Map(items.map((row) => [row.id, row]))
  const rows = [...unique.values()]
  const total = rows.reduce<number | null>(
    (sum, item) =>
      sum === null || item.main === null || item.auxiliary === null
        ? null
        : sum + item.main + item.auxiliary,
    0,
  )

  return { total, rows }
}

export function filterRecords(rows: SavedRecord[], query: string, bot: string, dataset: string) {
  const text = query.trim().toLocaleLowerCase()

  return rows.filter(
    (row) =>
      (!bot || bot === row.bot) &&
      (!dataset || dataset === row.dataset) &&
      [row.label, row.source, row.bot, row.dataset, row.date, row.unit, String(row.value)].some(
        (field) => field.toLocaleLowerCase().includes(text),
      ),
  )
}

/** What the screen asks the computer: everything kept, what a cleanup deletes, or to delete it. */
export type BotDataOp =
  { kind: 'view' } | { kind: 'preview'; id: string } | { kind: 'confirm'; token: string }

export type BotDataResult<Kind extends BotDataOp['kind']> = {
  view: BotDataView
  preview: { count: number; token: string }
  confirm: void
}[Kind]

export type BotDataView = { databases: Usage[]; records: Record<string, SavedRecord[]> }
