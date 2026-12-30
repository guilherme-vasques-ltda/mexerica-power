// Where a person's new files go and moving the old ones there (MEP-180 S6), and the copies a Bot
// saves into its own space (S10). Shown only on a server that announces them; anything the server
// adds later is ignored, and an answer missing what a screen needs is dropped.
import { connectBody, parseConnectPage } from './connect.ts'
import { botStoragePath, parseFile, safeId } from './contract.ts'

import type { StorageRequest } from './client.ts'
import type { ConnectInput, ConnectPage } from './connect.ts'
import type { StoredFile } from './contract.ts'

export type ConnectionState = 'ok' | 'reconnect' | 'retired'

export type MoveState = 'copying' | 'copied' | 'cancelled' | 'cleaning' | 'done'

export type StorageMove = {
  id: string
  state: MoveState
  /** Why it stopped on its own: where new files go changed under it. */
  stoppedByChange: boolean
  total: number
  copied: number
  oldCopies: number
  failures: { fileId: string; name: string | null; retrying: boolean }[]
  createdAt: string
}

/** A copy a Bot saved into its own space, and how much did not fit in it. */
export type SavedCopy = {
  file: StoredFile
  left: number
  /** One conversation only. Older responses can report a total without breaking it down. */
  leftMessages?: number
}

export type StoragePlaceOp =
  | { kind: 'connectPage' }
  | { kind: 'connect'; input: ConnectInput }
  | { kind: 'disconnect' }
  | { kind: 'moves' }
  | { kind: 'startMove' }
  | { kind: 'confirmMove'; moveId: string }
  | { kind: 'cancelMove'; moveId: string }
  | { kind: 'backup'; bot: string }
  | { kind: 'exportConversations'; bot: string; conversationId?: string }

export type StoragePlaceResult<K extends StoragePlaceOp['kind']> = K extends
  'connectPage' | 'connect'
  ? ConnectPage
  : K extends 'disconnect'
    ? null
    : K extends 'moves'
      ? StorageMove[]
      : K extends 'backup' | 'exportConversations'
        ? SavedCopy | null
        : StorageMove | null

/** The code a file kept on the person's computer answers with while that computer is off. */
export const DEVICE_OFF = 'storage_unavailable'

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

const MOVE_STATES: ReadonlySet<string> = new Set([
  'copying',
  'copied',
  'cancelled',
  'cleaning',
  'done',
])

const filesIn = (counts: Json, state: string) => {
  const count = counts[state]

  return isObject(count) && isCount(count.files) ? count.files : 0
}

function parseMove(raw: unknown): StorageMove | null {
  if (!isObject(raw)) return null
  const { id, state, createdAt } = raw

  if (!isText(id) || !isText(state) || !MOVE_STATES.has(state) || !isText(createdAt)) return null
  const counts = isObject(raw.files) ? raw.files : {}
  const failures = Array.isArray(raw.failures) ? raw.failures : []

  return {
    id,
    state: state as MoveState,
    stoppedByChange: raw.reason === 'destination_changed',
    total: Object.keys(counts).reduce((sum, key) => sum + filesIn(counts, key), 0),
    copied: filesIn(counts, 'moved') + filesIn(counts, 'removed'),
    oldCopies: isCount(raw.oldCopies) ? raw.oldCopies : 0,
    failures: failures.flatMap((item: unknown) =>
      isObject(item) && isText(item.fileId)
        ? [
            {
              fileId: item.fileId,
              name: isText(item.name) ? item.name : null,
              retrying: item.retrying === true,
            },
          ]
        : [],
    ),
    createdAt,
  }
}

export const parseMoves = (raw: unknown): StorageMove[] =>
  isObject(raw) && Array.isArray(raw.moves) ? raw.moves.flatMap((m) => parseMove(m) ?? []) : []

export const parseMoveAnswer = (raw: unknown): StorageMove | null =>
  isObject(raw) ? parseMove(raw.move) : null

/** A count, or the counts of each kind of thing left out of a backup, added up. */
function leftOut(raw: unknown): number {
  if (isCount(raw)) return raw
  if (!isObject(raw)) return 0

  return Object.values(raw).reduce<number>((sum, value) => sum + (isCount(value) ? value : 0), 0)
}

export function parseSavedCopy(raw: unknown): SavedCopy | null {
  const file = isObject(raw) ? parseFile(raw.file) : null

  return file && isObject(raw) ? { file, left: leftOut(raw.left) } : null
}

function parseConversationCopy(raw: unknown): SavedCopy | null {
  const copy = parseSavedCopy(raw)
  const left = isObject(raw) ? raw.left : undefined

  if (!copy || copy.file.state !== 'ready' || copy.file.folder !== 'conversas') return null
  if (isCount(left)) return copy
  if (!isObject(left) || !isCount(left.conversations) || !isCount(left.messages)) return null

  return {
    ...copy,
    left: left.conversations + left.messages,
    ...(left.conversations === 0 ? { leftMessages: left.messages } : {}),
  }
}

const PARSERS: Record<StoragePlaceOp['kind'], (raw: unknown) => unknown> = {
  connectPage: parseConnectPage,
  connect: parseConnectPage,
  disconnect: () => null,
  moves: parseMoves,
  startMove: parseMoveAnswer,
  confirmMove: parseMoveAnswer,
  cancelMove: parseMoveAnswer,
  backup: parseSavedCopy,
  exportConversations: parseSavedCopy,
}

/** The method, path and body of one request about where the person's files are. */
export function storagePlaceRequest(
  teamId: string,
  op: StoragePlaceOp,
): { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; path: string; body?: Json } {
  const team = `/agent/teams/${encodeURIComponent(safeId(teamId))}/mexerica-storage`
  const move = (id: string) => `${team}/moves/${encodeURIComponent(safeId(id))}`

  switch (op.kind) {
    case 'connectPage':
      return { method: 'GET', path: `${team}/connection` }
    case 'connect':
      return { method: 'PUT', path: `${team}/connection`, body: connectBody(op.input) }
    case 'disconnect':
      return { method: 'DELETE', path: `${team}/connection` }
    case 'moves':
      return { method: 'GET', path: `${team}/moves` }
    case 'startMove':
      return { method: 'POST', path: `${team}/moves` }
    case 'confirmMove':
      return { method: 'POST', path: `${move(op.moveId)}/confirm` }
    case 'cancelMove':
      return { method: 'POST', path: `${move(op.moveId)}/cancel` }
    case 'backup':
      return { method: 'POST', path: botStoragePath(op.bot, 'backup', { teamId }), body: {} }
    case 'exportConversations':
      return {
        method: 'POST',
        path: botStoragePath(op.bot, 'conversations/export', { teamId }),
        body: op.conversationId === undefined ? {} : { conversationId: safeId(op.conversationId) },
      }
  }
}

export async function runStoragePlace<Op extends StoragePlaceOp>(
  request: StorageRequest,
  teamId: string,
  op: Op,
): Promise<StoragePlaceResult<Op['kind']>> {
  const { method, path, body } = storagePlaceRequest(teamId, op)
  const answer = await request(method, path, body)

  const parse =
    op.kind === 'exportConversations' && op.conversationId !== undefined
      ? parseConversationCopy
      : PARSERS[op.kind]

  return parse(answer) as StoragePlaceResult<Op['kind']>
}
