// The receipt the server stores on a Bot's reply (MEP-474): what the tools' results say was done.
// Only the server writes it. Read piece by piece, so a newer server never breaks the chat.
import { objectOf } from '../chat/tool-payload.ts'

export const PROOF_PART = 'data-mexerica-proof'

const KINDS = ['file', 'page', 'search', 'command', 'message', 'helper', 'action'] as const
const STATES = ['done', 'read', 'failed', 'unconfirmed', 'refused'] as const

export type ProofKind = (typeof KINDS)[number]
export type ProofState = (typeof STATES)[number]
export type ProofItem = { state: ProofState; kind: ProofKind; name?: string; tool?: string }

export type RunProof = {
  read: { files: number; pages: number; searches: number }
  done: { files: number; messages: number; commands: number; other: number }
  asked: number
  failed: number
  unconfirmed: number
  refused: number
  items: ProofItem[]
}

export type ProofPart = { type: typeof PROOF_PART; data: RunProof }

const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0
const short = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 100) : undefined

function readItem(value: unknown): ProofItem[] {
  const item = objectOf(value)
  const state = STATES.find((one) => one === item?.state)

  if (!state) return []
  const kind = KINDS.find((one) => one === item?.kind) ?? 'action'
  const [name, tool] = [short(item?.name), short(item?.tool)]

  return [{ state, kind, ...(name ? { name } : {}), ...(tool ? { tool } : {}) }]
}

/** The part as stored, or null when it tells nothing this app can read. */
export function readProofPart(value: { data?: unknown }): ProofPart | null {
  const data = objectOf(value.data)
  const [read, done] = [objectOf(data?.read), objectOf(data?.done)]

  if (!data) return null
  const proof: RunProof = {
    read: {
      files: count(read?.files),
      pages: count(read?.pages),
      searches: count(read?.searches),
    },
    done: {
      files: count(done?.files),
      messages: count(done?.messages),
      commands: count(done?.commands),
      other: count(done?.other),
    },
    asked: count(data.asked),
    failed: count(data.failed),
    unconfirmed: count(data.unconfirmed),
    refused: count(data.refused),
    items: Array.isArray(data.items) ? data.items.slice(0, 40).flatMap(readItem) : [],
  }

  return proofRows(proof).length > 0 ? { type: PROOF_PART, data: proof } : null
}

export type RowKey =
  | 'failed'
  | 'unconfirmed'
  | 'refused'
  | 'saved'
  | 'sent'
  | 'commands'
  | 'other'
  | 'asked'
  | 'files'
  | 'pages'
  | 'searches'
export type ProofRow = { key: RowKey; count: number; items: ProofItem[] }

/** What needs the person's eyes, in every activity detail level. */
export const PROBLEMS: ReadonlySet<RowKey> = new Set(['failed', 'unconfirmed', 'refused'])

/** The rows that have something to say: what went wrong first, then what was done, then read. */
export function proofRows({ read, done, items, ...proof }: RunProof): ProofRow[] {
  const of = (state: ProofState, ...kinds: ProofKind[]) =>
    items.filter((item) => item.state === state && (!kinds.length || kinds.includes(item.kind)))
  const rows: ProofRow[] = [
    { key: 'failed', count: proof.failed, items: of('failed') },
    { key: 'unconfirmed', count: proof.unconfirmed, items: of('unconfirmed') },
    { key: 'refused', count: proof.refused, items: of('refused') },
    { key: 'saved', count: done.files, items: of('done', 'file') },
    { key: 'sent', count: done.messages, items: [] },
    { key: 'commands', count: done.commands, items: [] },
    { key: 'other', count: done.other, items: of('done', 'action', 'helper') },
    { key: 'asked', count: proof.asked, items: [] },
    { key: 'pages', count: read.pages, items: of('read', 'page') },
    { key: 'files', count: read.files, items: of('read', 'file') },
    { key: 'searches', count: read.searches, items: [] },
  ]

  return rows.filter((row) => row.count > 0)
}

/** The receipt on a message, when it carries exactly one. */
export function proofOf(message: { parts: readonly { type: string }[] }): RunProof | null {
  const found = message.parts.filter((part): part is ProofPart => part.type === PROOF_PART)

  return found.length === 1 ? found[0]!.data : null
}
