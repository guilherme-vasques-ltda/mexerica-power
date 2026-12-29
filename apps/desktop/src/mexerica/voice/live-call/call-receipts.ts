const states = ['pending', 'queued', 'received', 'failed', 'unconfirmed', 'result'] as const

type ReceiptState = (typeof states)[number]

function knownState(value: unknown): value is ReceiptState {
  return states.some((state) => state === value)
}

function timestamp(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z$/u.test(value)
  )
    return false
  const time = Date.parse(value)

  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 16) === value.slice(0, 16)
}

function receipt(value: unknown) {
  const row = value as Record<string, unknown> | null

  if (
    !row ||
    typeof row.id !== 'string' ||
    typeof row.callId !== 'string' ||
    typeof row.preview !== 'string' ||
    !timestamp(row.at) ||
    !knownState(row.state) ||
    (row.answer !== undefined && typeof row.answer !== 'string')
  )
    throw new Error('Invalid call receipt')

  const { id, callId, preview, at, state, answer } = row

  return { id, callId, preview, at, state, answer }
}

export function parseCallReceipts(value: unknown) {
  const requests = (value as { requests?: unknown } | null)?.requests

  if (!Array.isArray(requests)) throw new Error('Invalid call receipts')

  return requests.map(receipt)
}
