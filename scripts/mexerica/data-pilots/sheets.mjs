import { createHash } from 'node:crypto'

const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const scopeOf = ({ accountId, spreadsheetId, sheetId, range }) => [
  accountId,
  spreadsheetId,
  sheetId,
  range,
]

function validRow(row, width) {
  return (
    Array.isArray(row) &&
    row.length === width &&
    [...row].every(
      (cell) =>
        cell === null ||
        typeof cell === 'string' ||
        typeof cell === 'boolean' ||
        Number.isFinite(cell) ||
        (typeof cell?.formula === 'string' &&
          cell.formula.startsWith('=') &&
          Object.keys(cell).length === 1),
    )
  )
}

function indexByText(rows, column) {
  const byKey = new Map()

  for (const row of rows) {
    const key = row[column]

    if (typeof key !== 'string' || key.trim() === '') continue
    const matches = byKey.get(key) ?? []

    matches.push(row)
    byKey.set(key, matches)
  }

  return byKey
}

/** The snapshot uses entered values. A formula is explicitly represented as {formula: '=...'}. */
export function previewSheet(snapshot, { keyColumn, rows }) {
  const { columns, rows: current, complete, revision } = snapshot
  const scope = scopeOf(snapshot)

  if (
    complete !== true ||
    [snapshot.accountId, snapshot.spreadsheetId, snapshot.range].some(
      (part) => typeof part !== 'string' || part.length === 0,
    ) ||
    !Number.isSafeInteger(snapshot.sheetId) ||
    snapshot.sheetId < 0 ||
    typeof revision !== 'string' ||
    !Array.isArray(columns) ||
    columns.some((column) => typeof column !== 'string' || !column.length) ||
    new Set(columns).size !== columns.length ||
    !columns.includes(keyColumn) ||
    !Array.isArray(current) ||
    !Array.isArray(rows) ||
    ![...current, ...rows].every((row) => validRow(row, columns.length))
  )
    return { state: 'invalid_snapshot' }

  const keyIndex = columns.indexOf(keyColumn)

  if (current.some((row) => typeof row[keyIndex] !== 'string' || row[keyIndex].trim() === ''))
    return { state: 'invalid_snapshot' }
  const existing = indexByText(current, keyIndex)
  const incoming = indexByText(rows, keyIndex)
  const counts = { new: 0, changed: 0, equal: 0, ambiguous: 0 }
  const append = []
  const entries = []

  for (const row of rows) {
    const key = row[keyIndex]
    const found = existing.get(key) ?? []
    const [prior] = found
    let status = 'ambiguous'

    if (incoming.get(key)?.length === 1 && found.length <= 1) {
      if (prior && digest(prior) === digest(row)) status = 'equal'
      else if (!row.some((value) => value?.formula) && !prior?.some((value) => value?.formula))
        status = prior ? 'changed' : 'new'
    }
    if (status === 'new') append.push(row)
    counts[status]++
    entries.push({ key: typeof key === 'string' ? key : null, status })
  }

  return {
    state: 'preview',
    counts,
    entries,
    append,
    scope,
    approval: digest([scope, revision, columns, current, keyColumn, rows]),
  }
}

/** Exercises approval and a possible append using an injected synthetic writer. */
export function sheetAppendProof(appendRows) {
  const attempts = new Map()

  return async ({ approved, proposed, current, grant }) => {
    const live = previewSheet(current, proposed)

    if (live.state !== 'preview' || approved !== live.approval) return 'stale'
    if (
      grant?.accountId !== live.scope[0] ||
      !Array.isArray(grant.operations) ||
      !grant.operations.includes('append_values')
    )
      return 'denied'
    if (live.counts.changed || live.counts.ambiguous) return 'requires_review'
    if (!live.append.length) return 'no_changes'
    if (attempts.has(approved)) return attempts.get(approved)
    attempts.set(approved, 'pending')
    let outcome

    try {
      outcome = await appendRows({ scope: live.scope, rows: live.append, inputMode: 'RAW' })
    } catch {
      outcome = 'uncertain'
    }
    if (outcome !== 'accepted' && outcome !== 'refused') outcome = 'uncertain'
    attempts.set(approved, outcome)

    return outcome
  }
}
