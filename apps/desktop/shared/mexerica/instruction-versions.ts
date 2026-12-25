import { BOT_CAPABILITIES_PATH } from './approval-default.ts'

const SOURCES = ['person', 'card', 'bot', 'import', 'restore', 'earlier'] as const

export type InstructionSource = (typeof SOURCES)[number]
export type InstructionVersion = {
  revision: number
  /** Absent when a newer server names a way this app does not know. */
  source?: InstructionSource
  /** Absent for the text a Bot had before its history began. */
  createdAt?: string
}
export type InstructionVersionText = InstructionVersion & { instructions: string }
export type BotRef = { teamId: string; sessionId: string }
export type RestoreInstructionsRequest = BotRef & {
  revision: number
  /** The newest version on screen: the server refuses when there is a newer one. */
  expectedRevision: number
}
export type RestoredInstructions = { instructions: string; revision: number }

export type InstructionVersionsWindowApi = {
  mexericaInstructionVersionsOffered(): Promise<boolean>
  mexericaInstructionVersions(bot: BotRef): Promise<InstructionVersion[]>
  mexericaInstructionVersion(
    request: BotRef & { revision: number },
  ): Promise<InstructionVersionText>
  mexericaRestoreInstructions(request: RestoreInstructionsRequest): Promise<RestoredInstructions>
  mexericaInstructionVersionDeleteOffered(): Promise<boolean>
  mexericaDeleteInstructionVersion(request: BotRef & { revision: number }): Promise<void>
}

export const instructionVersionsPath = ({ sessionId }: BotRef, rest = '') =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/instructions/versions${rest}`

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isRevision = (value: unknown): value is number => Number.isSafeInteger(value) && value !== 0

type Read = (path: string) => Promise<unknown>

async function announces(read: Read, feature: string) {
  const features = await read(BOT_CAPABILITIES_PATH).catch(() => null)

  return isObject(features) && features[feature] === 1
}

/** Only `instructionVersions: 1` counts: an older server keeps the editor as it was. */
export const readInstructionVersionsOffer = (read: Read) => announces(read, 'instructionVersions')

/** A server that keeps the versions but erases none shows them without the way to delete. */
export const readInstructionVersionDeleteOffer = (read: Read) =>
  announces(read, 'instructionVersionDelete')

function parseVersion(value: unknown): InstructionVersion | null {
  if (!isObject(value) || !isRevision(value.revision)) return null
  const source = SOURCES.find((known) => known === value.source)

  return {
    revision: value.revision,
    ...(source ? { source } : {}),
    ...(typeof value.createdAt === 'string' ? { createdAt: value.createdAt } : {}),
  }
}

/** The versions, newest first; an answer this app cannot read is an error, never an empty list. */
export function parseInstructionVersions(value: unknown): InstructionVersion[] {
  if (!isObject(value) || !Array.isArray(value.items))
    throw new Error('Unreadable instruction versions')

  return value.items
    .flatMap((item) => parseVersion(item) ?? [])
    .sort((a, b) => b.revision - a.revision)
}

export function parseInstructionVersion(value: unknown): InstructionVersionText {
  const item = isObject(value) ? value.item : null
  const version = parseVersion(item)

  if (!version || !isObject(item) || typeof item.instructions !== 'string')
    throw new Error('Unreadable instruction version')

  return { ...version, instructions: item.instructions }
}

export function parseRestoredInstructions(value: unknown): RestoredInstructions {
  if (!isObject(value) || typeof value.instructions !== 'string' || !isRevision(value.revision))
    throw new Error('Unreadable restored instructions')

  return { instructions: value.instructions, revision: value.revision }
}
