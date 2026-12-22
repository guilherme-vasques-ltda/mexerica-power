// Deleting one's own archived Bot for good (MEP-1606), as the server answers it. The server says
// `botDeletion` on the storage capabilities; an older one never does, and the action stays off.
import { safeId } from '../../src/mexerica/files/contract.ts'

import type { StorageRequest } from '../../src/mexerica/files/client.ts'

type StoredCount = { count: number; bytes: number; onComputer: number }

/** What goes and what stays, read before the person confirms. */
export type BotDeletionPreview = {
  /** The name to type. */
  name: string
  busy: boolean
  files: StoredCount
  /** The Bot's own documents; the bytes are of every version kept. */
  documents: StoredCount
  messages: number
  topics: number
  triggers: number
  whatsapp: boolean
  keepsTasks: number
  keepsGroups: number
  /** Personal documents the Bot was allowed to open; only that permission goes. */
  keepsDocuments: number
}

export type BotDeletion = { id: string; name: string } & (
  | { state: 'running'; waiting?: 'computer' | 'other' }
  | { state: 'done'; freed: { bytes: number; files: number } }
)

export type BotDeletionOp =
  | { kind: 'list' }
  | { kind: 'preview'; sessionId: string }
  | { kind: 'confirm'; sessionId: string; name: string }

export type BotDeletionResult<K extends BotDeletionOp['kind']> = K extends 'list'
  ? BotDeletion[]
  : K extends 'preview'
    ? BotDeletionPreview
    : BotDeletion

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0

/** A deletion this app can tell the person about; a finished one is dropped once it has no name. */
export function parseBotDeletion(raw: unknown): BotDeletion | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null
  if (typeof raw.name !== 'string' || !raw.name) return null
  const { id, name, state, waiting, freed } = raw

  if (state === 'running') {
    if (waiting === undefined) return { id, name, state }

    return { id, name, state, waiting: waiting === 'computer' ? 'computer' : 'other' }
  }
  if (state !== 'done' || !isObject(freed)) return null
  const { bytes, files } = freed

  return isCount(bytes) && isCount(files) ? { id, name, state, freed: { bytes, files } } : null
}

function storedCount(raw: unknown): StoredCount | null {
  if (!isObject(raw)) return null
  const { count, bytes, onComputer } = raw

  return isCount(count) && isCount(bytes) && isCount(onComputer)
    ? { count, bytes, onComputer }
    : null
}

/** Nothing is confirmed over a preview this app cannot read whole. */
export function parseBotDeletionPreview(raw: unknown): BotDeletionPreview {
  const fail = () => new Error('The server answered with an unknown preview')

  if (!isObject(raw) || !isObject(raw.deletes) || !isObject(raw.keeps)) throw fail()
  const { messages, topics, triggers, whatsapp } = raw.deletes
  const { tasks, groups, documents: shared } = raw.keeps
  const files = storedCount(raw.deletes.files)
  const documents = storedCount(raw.deletes.documents)

  if (typeof raw.name !== 'string' || !raw.name || !files || !documents) throw fail()
  if (!isCount(messages) || !isCount(topics) || !isCount(triggers)) throw fail()
  if (!isCount(tasks) || !isCount(groups) || !isCount(shared)) throw fail()

  return {
    name: raw.name,
    busy: raw.busy !== false,
    files,
    documents,
    messages,
    topics,
    triggers,
    whatsapp: whatsapp === true,
    keepsTasks: tasks,
    keepsGroups: groups,
    keepsDocuments: shared,
  }
}

export async function runBotDeletion<Op extends BotDeletionOp>(
  request: StorageRequest,
  teamId: string,
  op: Op,
): Promise<BotDeletionResult<Op['kind']>> {
  const read = async (): Promise<BotDeletion[] | BotDeletionPreview | BotDeletion> => {
    const query = `?teamId=${encodeURIComponent(safeId(teamId))}`

    if (op.kind === 'list') {
      const answer = await request('GET', `/agent/mexerica-bot-deletions${query}`)
      const found = isObject(answer) && Array.isArray(answer.deletions) ? answer.deletions : []

      return found.map(parseBotDeletion).filter((deletion) => deletion !== null)
    }
    const path = `/agent/bots/${encodeURIComponent(safeId(op.sessionId))}/mexerica-deletion${query}`

    if (op.kind === 'preview') return parseBotDeletionPreview(await request('GET', path))
    const answer = await request('POST', path, { name: op.name })
    const deletion = parseBotDeletion(isObject(answer) ? answer.deletion : null)

    if (!deletion) throw new Error('The server answered without the deletion')

    return deletion
  }

  return (await read()) as BotDeletionResult<Op['kind']>
}

/** The same reading of a name the server does: as the person sees it, never as bytes. */
export const typedName = (name: string) => name.normalize('NFC').trim().replace(/\s+/gu, ' ')
