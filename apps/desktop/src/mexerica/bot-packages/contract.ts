/** What a complete Bot package brings (MEP-1935), as the app shows it before it is installed. */
export type PackageItem = { key: string; description: string; needs: string[] }
export type PackageRequirement = { provider: string; required: boolean; reason: string }

export type BotPackageCard = {
  id: string
  version: string
  name: string
  author: string
  category: string
  /** The Mexeriquinha it wears. */
  role: string
  summary: string
  highlights: string[]
  examples: string[]
  instructions: string
  skills: PackageItem[]
  commands: PackageItem[]
  memories: string[]
  routines: { key: string; name: string; connections?: string[] }[]
  requirements: PackageRequirement[]
}

export type PackageAnswer =
  { ok: true; body: unknown } | { ok: false; status: number; code?: string }

export type InstalledBot = { botId: string; packageId: string; version: string; name: string }
export type PackageNote = { id?: string; text: string }
export type RequirementState = 'ready' | 'missing' | 'unknown'
export type RoutineCheck = { key: string } & (
  { state: 'unverified' | 'unread' | 'deleted' } | { state: 'on' | 'off'; id: string; name: string }
)
export type BotPackage = {
  packageId: string
  version: string
  revision: number
  skills: PackageItem[]
  requirements: (PackageRequirement & { state: RequirementState })[]
  routineChecks: RoutineCheck[]
  commands: PackageItem[]
  memories: { id: string; text: string }[]
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : [])
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const STATES: readonly RequirementState[] = ['ready', 'missing', 'unknown']

/** True only where the server announces it; an older server would refuse a complete package. */
export const parsePackagesOffer = (value: unknown) =>
  record(record(value).botPackages).version === 1

export const parseRoutineReviewOffer = (value: unknown) =>
  parsePackagesOffer(value) && record(record(value).botPackages).routineReview === true

export const cardsCompatibleWithOffer = (cards: BotPackageCard[], value: unknown) =>
  record(record(value).botPackages).routineConnections === true
    ? cards
    : cards.filter(
        (card) => !list(card.routines).some((routine) => routine.connections !== undefined),
      )

export const parseInstalledBots = (value: unknown): InstalledBot[] =>
  list(record(value).bots)
    .map((bot) => ({
      botId: text(bot.botId),
      packageId: text(bot.packageId),
      version: text(bot.version),
      name: text(bot.name),
    }))
    .filter((bot) => bot.botId && bot.packageId)

const packageItems = (value: unknown): PackageItem[] =>
  list(value)
    .map((item) => ({
      key: text(item.key),
      description: text(item.description),
      needs: Array.isArray(item.needs) ? item.needs.map(text).filter(Boolean) : [],
    }))
    .filter((item) => item.key)

function routineChecks(value: unknown): RoutineCheck[] {
  return list(value).flatMap((row): RoutineCheck[] => {
    const key = text(row.key)
    const id = text(row.id)
    const name = text(row.name)

    if (!key) return []
    if ((row.state === 'on' || row.state === 'off') && id && name)
      return [{ key, state: row.state, id, name }]

    return [
      { key, state: row.state === 'unread' || row.state === 'deleted' ? row.state : 'unverified' },
    ]
  })
}

export function parseBotPackage(value: unknown): BotPackage {
  const body = record(value)

  if (typeof body.packageId !== 'string' || typeof body.revision !== 'number')
    throw new Error('Invalid package')

  return {
    packageId: body.packageId,
    version: text(body.version),
    revision: body.revision,
    requirements: list(body.requirements).map((item) => ({
      provider: text(item.provider),
      required: item.required === true,
      reason: text(item.reason),
      state: STATES.find((state) => state === item.state) ?? 'unknown',
    })),
    skills: packageItems(body.skills),
    routineChecks: routineChecks(body.routineChecks),
    commands: packageItems(body.commands),
    memories: list(body.memories).map((item) => ({ id: text(item.id), text: text(item.text) })),
  }
}

type Note = { id: string; text: string }
export type NoteRow = PackageNote & { row: string }

/**
 * The notes being edited, over what the server has now. `base` is what it had when they were edited:
 * a line changed or deleted here stays so, and any other follows the server.
 */
export function mergeNotes(
  base: readonly Note[],
  mine: readonly NoteRow[],
  now: readonly Note[],
): NoteRow[] {
  const before = new Map(base.map((note) => [note.id, note.text]))
  const after = new Map(now.map((note) => [note.id, note.text]))
  const kept = mine.flatMap((note) => {
    if (note.id === undefined || note.text !== before.get(note.id)) return [note]
    const text = after.get(note.id)

    return text === undefined ? [] : [{ ...note, text }]
  })
  const added = now.filter((note) => !before.has(note.id))

  return [...kept, ...added.map((note) => ({ ...note, row: note.id }))]
}

export function isNewer(version: string, than: string): boolean {
  const [next, old] = [version, than].map((value) => value.split('.').map(Number))
  const at = [0, 1, 2].find((index) => next?.[index] !== old?.[index])

  return at !== undefined && (next?.[at] ?? 0) > (old?.[at] ?? 0)
}

/** A package command goes ahead of an agent command with its name: the server answers it first. */
export function withPackageCommands<T extends { name: string; description?: string }>(
  own: readonly T[],
  commands: readonly PackageItem[],
): (T | { name: string; description: string })[] {
  if (commands.length === 0) return [...own]
  const names = new Set(commands.map((command) => command.key))

  return [
    ...commands.map(({ key, description }) => ({ name: key, description })),
    ...own.filter((command) => !names.has(command.name.toLowerCase())),
  ]
}

const NAMES: Record<string, string> = {
  gmail: 'Gmail',
  googledrive: 'Google Drive',
  googlesheets: 'Google Sheets',
  googlecalendar: 'Google Calendar',
  github: 'GitHub',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
}

export const providerName = (provider: string) =>
  NAMES[provider] ?? provider.charAt(0).toUpperCase() + provider.slice(1)

/** With the names the template search reads. */
export const searchable = (card: BotPackageCard) => ({
  ...card,
  integrations: card.requirements.map((item) => ({ name: providerName(item.provider) })),
})
